package com.myapp.todo;

import jakarta.persistence.EntityManager;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.http.HttpStatus;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

import java.time.*;
import java.util.*;

import static com.myapp.todo.BoardTicket.Status.*;

@Service
@EnableScheduling
public class WorkTimer {
    static final ZoneId ZONE = ZoneId.of("Asia/Kolkata");
    private final TodoItemRepository tasks;
    private final TicketRepository tickets;
    private final SessionRepository sessions;
    private final TransactionTemplate tx;
    private final EntityManager em;
    private final Clock clock;

    public WorkTimer(TodoItemRepository tasks, TicketRepository tickets, SessionRepository sessions,
                     TransactionTemplate tx, EntityManager em, Clock clock) {
        this.tasks = tasks;
        this.tickets = tickets;
        this.sessions = sessions;
        this.tx = tx;
        this.em = em;
        this.clock = clock;
    }

    public record Active(String id, Long taskId, String ticketId, Long summaryId, String name,
                         long startedAt, long cutoff, long previousMs, long serverNow) {}

    // Keep the monitor until commit, including project-wide and goal cleanup.
    public synchronized <T> T retire(java.util.function.Supplier<T> action) {
        return tx.execute(status -> action.get());
    }

    public boolean hasSessions(long taskId) {
        return sessions.existsByTaskId(taskId);
    }

    private WorkSession current() {
        return sessions.findByActiveSlot(1).orElse(null);
    }

    // Unlike active(), this check must not expire a session or load task data.
    synchronized boolean isTimingTicket(String ticketId) {
        var session = current();
        return session != null && ticketId.equals(session.getTicketId());
    }

    @EventListener(ApplicationReadyEvent.class)
    public synchronized void recover() {
        expire();
        // Legacy clients kept start times only in browser storage. Never invent elapsed time.
        WorkSession active = current();
        for (var task : tasks.findByInProgressTrue()) {
            if (active == null || !task.getId().equals(active.getTaskId())) {
                task.setInProgress(false);
                tasks.save(task);
            }
        }
    }

    @Scheduled(cron = "0 0 0 * * *", zone = "Asia/Kolkata")
    public synchronized void expire() {
        var active = current();
        if (active != null && clock.millis() >= active.getCutoff()) {
            tx.executeWithoutResult(s -> close(active, active.getCutoff()));
        }
    }

    public synchronized Active active() {
        expire();
        var session = current();
        if (session == null) return null;
        String name;
        long previous;
        if (session.getTaskId() != null) {
            var task = tasks.findById(session.getTaskId()).orElse(null);
            if (task == null || task.isComplete()) {
                pause(session.getId());
                return null;
            }
            name = task.getName();
            previous = task.getTimeTaken() == null ? 0 : task.getTimeTaken();
        } else {
            var ticket = tickets.findById(session.getTicketId()).orElseThrow();
            name = "#" + ticket.getTicketNumber() + " " + ticket.getTitle();
            previous = ticket.getTimeTaken();
        }
        return new Active(session.getId(), session.getTaskId(), session.getTicketId(), session.getSummaryId(),
                name, session.getStartedAt(), session.getCutoff(), previous, clock.millis());
    }

    public synchronized void pause(String sessionId) {
        var active = current();
        if (active != null && active.getId().equals(sessionId)) {
            tx.executeWithoutResult(s -> close(active, clock.millis()));
        }
    }

    public synchronized void stopTask(long id) {
        var active = current();
        if (active != null && Objects.equals(id, active.getTaskId())) pause(active.getId());
    }

    public synchronized void pauseBoard(String boardId) {
        var active = current();
        if (active != null && active.getTicketId() != null &&
                tickets.findById(active.getTicketId()).orElseThrow().getBoardId().equals(boardId)) {
            pause(active.getId());
        }
    }

    public synchronized TodoItem toggleTask(long id, boolean start) {
        expire();
        var task = tasks.findById(id).orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        if (start && (task.isComplete() || task.getBoardId() != null))
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Only open tasks can run");
        var active = current();
        boolean running = active != null && Objects.equals(active.getTaskId(), id);
        if (start == running) return task;
        long now = clock.millis();
        return tx.execute(s -> {
            if (active != null) close(active, now, false);
            if (start) {
                begin(id, null, null, now);
                task.setInProgress(true);
                return tasks.save(task);
            }
            return tasks.findById(id).orElseThrow();
        });
    }

    public synchronized BoardTicket transition(ProjectBoard board, BoardTicket ticket, BoardTicket.Status next, boolean resume,
                                               List<BoardTicket> additional, long earned) {
        var active = current();
        long now = clock.millis();
        boolean running = active != null && ticket.getId().equals(active.getTicketId());
        LocalDate day = Instant.ofEpochMilli(now).atZone(ZONE).toLocalDate();
        if (next == IN_PROGRESS && (running || (ticket.getStatus() == IN_PROGRESS && !resume))) {
            return tx.execute(s -> {
                if (earned > 0) em.persist(new BoardCompletion(ticket, day.toString(), earned));
                return tickets.save(ticket);
            });
        }
        TodoItem summary = next == IN_PROGRESS ? tasks.findByBoardIdAndTaskDate(board.getId(), day).orElse(null) : null;
        int order = next == IN_PROGRESS && summary == null ?
                TodoService.nextDayOrder(tasks.findByTaskDate(day)) : 0;
        return tx.execute(s -> {
            // SQLite's Hibernate ID allocator needs a separate writer. Allocate the
            // summary before this transaction acquires a read or write lock.
            TodoItem daily = summary;
            if (next == IN_PROGRESS && daily == null) {
                daily = new TodoItem(day, order, "None", board.getProject());
                daily.setBoardId(board.getId());
                daily.setComplete(true);
                daily.setTimeTaken(0L);
                daily.setPriority(0);
                daily.setRepeatType(TodoItem.RepeatPattern.NONE);
                daily.setRepeatDuration(0);
                daily.setCreatedAt(Instant.ofEpochMilli(now).atZone(ZONE).toLocalDateTime());
                daily.setCompletedAt(daily.getCreatedAt());
                daily = tasks.save(daily);
            }
            if (active != null && (running || next == IN_PROGRESS)) {
                close(active, now, false);
                if (running) {
                    var stopped = tickets.findById(ticket.getId()).orElseThrow();
                    ticket.setTimeTaken(stopped.getTimeTaken());
                    ticket.setVersion(stopped.getVersion());
                }
            }
            if (next == DONE && ticket.getStatus() != DONE) {
                ticket.setLastDoneAt(now);
            }
            if (earned > 0) em.persist(new BoardCompletion(ticket, day.toString(), earned));
            ticket.setStatus(next);
            BoardTicket saved = tickets.save(ticket);
            // Bulk creation shares a single commit, timestamp and timer start.
            for (var extra : additional) {
                extra.setStatus(next);
                if (next == DONE) {
                    extra.setLastDoneAt(now);
                    em.persist(new BoardCompletion(extra, day.toString(), 1));
                }
                em.persist(extra);
            }
            if (next == IN_PROGRESS) {
                begin(null, saved.getId(), daily.getId(), now);
                describe(tasks.findById(daily.getId()).orElseThrow());
            }
            return saved;
        });
    }

    private void begin(Long taskId, String ticketId, Long summaryId, long now) {
        var session = new WorkSession();
        session.setId(UUID.randomUUID().toString());
        session.setActiveSlot(1);
        session.setStartedAt(now);
        session.setCutoff(Instant.ofEpochMilli(now).atZone(ZONE).toLocalDate().plusDays(1)
                .atStartOfDay(ZONE).toInstant().toEpochMilli());
        session.setTaskId(taskId);
        session.setTicketId(ticketId);
        session.setSummaryId(summaryId);
        sessions.save(session);
    }

    private void close(WorkSession session, long now) {
        close(session, now, true);
    }

    private void close(WorkSession session, long now, boolean pauseTicket) {
        long end = Math.max(session.getStartedAt(), Math.min(now, session.getCutoff()));
        long elapsed = end - session.getStartedAt();
        session.setEndedAt(end);
        session.setActiveSlot(null);
        sessions.save(session);
        if (session.getTicketId() != null) {
            var ticket = tickets.findById(session.getTicketId()).orElseThrow();
            ticket.setTimeTaken(ticket.getTimeTaken() + elapsed);
            if (pauseTicket) ticket.setStatus(PAUSED);
            tickets.save(ticket);
            tasks.findById(session.getSummaryId()).ifPresent(summary -> {
                summary.setTimeTaken(summary.getTimeTaken() + elapsed);
                describe(summary);
            });
        } else {
            tasks.findById(session.getTaskId()).ifPresent(task -> {
                task.setTimeTaken((task.getTimeTaken() == null ? 0 : task.getTimeTaken()) + elapsed);
                task.setInProgress(false);
                tasks.save(task);
            });
        }
        em.flush(); // Free the unique slot before inserting a replacement session.
    }

    private void describe(TodoItem summary) {
        var totals = new LinkedHashMap<String, Long>();
        for (var session : sessions.findBySummaryIdOrderByStartedAt(summary.getId())) {
            long elapsed = session.getEndedAt() == null ? 0 : session.getEndedAt() - session.getStartedAt();
            totals.merge(session.getTicketId(), elapsed, Long::sum);
        }
        var lines = new StringJoiner("\n");
        totals.forEach((id, ms) -> tickets.findById(id).ifPresent(t -> {
            long minutes = ms / 60000;
            String duration = minutes > 0 ? (minutes >= 60 ? minutes / 60 + "h " : "") + minutes % 60 + "m" : ms / 1000 + "s";
            lines.add("#" + t.getTicketNumber() + " " + t.getTitle() + " · " + duration);
        }));
        summary.setDescription(lines.toString());
        tasks.save(summary);
    }
}
