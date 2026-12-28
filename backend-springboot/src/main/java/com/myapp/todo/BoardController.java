package com.myapp.todo;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;
import java.util.Map;
import java.util.HashMap;
import java.util.UUID;
import java.util.stream.StreamSupport;

@RestController
@RequestMapping("/todo/boards")
public class BoardController {
    private final BoardRepository boards;
    private final TicketRepository tickets;
    private final CompletionRepository completions;
    private final WorkTimer timer;
    private final ObjectMapper json;

    public BoardController(BoardRepository boards, TicketRepository tickets, WorkTimer timer,
                           CompletionRepository completions, ObjectMapper json) {
        this.boards = boards;
        this.tickets = tickets;
        this.completions = completions;
        this.timer = timer;
        this.json = json;
    }

    public record Settings(String project, boolean enabled, String archiveId) {}
    public record Check(String title, boolean done, Integer points, String id, boolean covered) {
        public Check(String title, boolean done, Integer points) {
            this(title, done, points, null, false);
        }
        public Check {
            if (points == null) points = 1;
        }
    }
    public record Edit(String id, Long version, String title, String notes, int priority,
                       Integer estimatedMinutes, BoardTicket.Status status, List<Check> checklist, boolean resume, String parentId) {}
    public record Board(String id, String project, String archivedName, boolean enabled, List<BoardTicket> tickets,
                        Map<String, Long> doneCounts) {}

    @GetMapping("/timer")
    public WorkTimer.Active active() { return timer.active(); }

    @PostMapping("/timer/{id}/pause")
    public void pause(@PathVariable String id) { timer.pause(id); }

    @GetMapping
    public List<Board> list() {
        timer.expire();
        return assignments();
    }

    @GetMapping("/assignments")
    public List<Board> assignments() {
        Map<String, Map<String, Long>> counts = new HashMap<>();
        for (var row : completions.dailyCounts()) {
            counts.computeIfAbsent(row.getBoardId(), key -> new HashMap<>())
                    .put(row.getCompletedDay(), row.getTotal());
        }
        return StreamSupport.stream(boards.findAll().spliterator(), false)
                .map(b -> new Board(b.getId(), b.getProject(), b.getArchivedName(), b.isEnabled(),
                        b.isEnabled() ? tickets.findByBoardIdAndDeletedAtMsIsNullOrderByTicketNumber(b.getId()) : List.of(),
                        counts.getOrDefault(b.getId(), Map.of())))
                .toList();
    }

    @PutMapping
    public ProjectBoard configure(@RequestBody Settings settings) {
        synchronized (timer) {
            return configureLocked(settings);
        }
    }

    private ProjectBoard configureLocked(Settings settings) {
        if (settings.project() == null || settings.project().isBlank() || settings.project().strip().length() > 255)
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid software project name");
        String name = settings.project().strip();
        if (settings.archiveId() != null) {
            if (boards.findByProject(name).isPresent())
                throw new ResponseStatusException(HttpStatus.CONFLICT, "Project already has a board");
            var archived = boards.findById(settings.archiveId()).filter(b -> b.getProject() == null)
                    .orElseThrow(() -> new ResponseStatusException(HttpStatus.CONFLICT, "Archive unavailable"));
            archived.setProject(name);
            archived.setArchivedName(null);
            archived.setEnabled(true);
            return boards.save(archived);
        }
        var board = boards.findByProject(name).orElseGet(() -> {
            var created = new ProjectBoard();
            created.setId(UUID.randomUUID().toString());
            created.setProject(name);
            return created;
        });
        if (!settings.enabled()) timer.pauseBoard(board.getId());
        board.setEnabled(settings.enabled());
        return boards.save(board);
    }

    public enum Location { TOP, BOTTOM }
    public record Bulk(BoardTicket.Status status, Location location, List<String> titles) {}

    private long firstPosition(List<BoardTicket> existing, BoardTicket.Status status, Location location, int count) {
        var orders = existing.stream().filter(t -> t.getStatus() == status).mapToLong(BoardTicket::position);
        return location == Location.TOP ? orders.min().orElse(0) - count : orders.max().orElse(0) + 1;
    }

    @PostMapping("/{boardId}/tickets/bulk")
    public void bulk(@PathVariable String boardId, @RequestBody Bulk input) {
        if (input.status() == null || input.location() == null || input.titles() == null || input.titles().isEmpty()
                || input.titles().stream().anyMatch(t -> t == null || t.isBlank() || t.length() > 200))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid ticket list");
        synchronized (timer) {
            timer.expire();
            var board = boards.findById(boardId).filter(ProjectBoard::isEnabled)
                    .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
            var existing = tickets.findByBoardIdAndDeletedAtMsIsNullOrderByTicketNumber(boardId);
            long order = firstPosition(existing, input.status(), input.location(), input.titles().size());
            int firstNumber = tickets.nextNumber(boardId);
            var batch = new java.util.ArrayList<BoardTicket>();
            for (String title : input.titles()) {
                var ticket = new BoardTicket();
                ticket.setId(UUID.randomUUID().toString());
                ticket.setBoardId(boardId);
                ticket.setTicketNumber(firstNumber + batch.size());
                ticket.setLaneOrder(order++);
                ticket.setTitle(title.strip());
                ticket.setEstimatedMinutes(10);
                ticket.setNotes("");
                ticket.setChecklist("[]");
                batch.add(ticket);
            }
            timer.transition(board, batch.getFirst(), input.status(), false, batch.subList(1, batch.size()),
                    input.status() == BoardTicket.Status.DONE ? 1 : 0);
        }
    }

    public record PopOut(long version, int index) {}

    @PostMapping("/{boardId}/tickets/{id}/pop-out")
    public BoardTicket popOut(@PathVariable String boardId, @PathVariable String id, @RequestBody PopOut request)
            throws com.fasterxml.jackson.core.JsonProcessingException {
        synchronized (timer) {
            timer.expire();
            var board = boards.findById(boardId).filter(ProjectBoard::isEnabled)
                    .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
            var parent = tickets.findById(id).filter(t -> t.getDeletedAtMs() == null && boardId.equals(t.getBoardId()))
                    .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
            if (parent.getVersion() != request.version())
                throw new ResponseStatusException(HttpStatus.CONFLICT, "Ticket changed");
            var checks = new java.util.ArrayList<>(List.of(json.readValue(parent.getChecklist(), Check[].class)));
            if (request.index() < 0 || request.index() >= checks.size())
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid subtask");
            var check = checks.remove(request.index());
            var remaining = json.writeValueAsString(checks);
            var existing = tickets.findByBoardIdAndDeletedAtMsIsNullOrderByTicketNumber(boardId);
            var child = new BoardTicket();
            child.setId(UUID.randomUUID().toString());
            child.setBoardId(boardId);
            child.setTicketNumber(tickets.nextNumber(boardId));
            child.setTitle(check.title());
            child.setCovered(check.covered());
            child.setNotes("");
            child.setChecklist("[]");
            child.setEstimatedMinutes(switch (check.points()) {
                case 1 -> 10;
                case 2 -> 30;
                case 3 -> 60;
                default -> throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid points");
            });
            var next = check.done() ? BoardTicket.Status.DONE : BoardTicket.Status.TODO;
            child.setLaneOrder(firstPosition(existing, next, Location.TOP, 1));
            return timer.retire(() -> {
                parent.setChecklist(remaining);
                tickets.save(parent);
                return timer.transition(board, child, next, false, List.of(), 0);
            });
        }
    }

    public record WorkStatus(Long version, BoardTicket.Status status) {}

    @PutMapping("/{boardId}/tickets/{id}/work-status")
    public BoardTicket workStatus(@PathVariable String boardId, @PathVariable String id,
                                  @RequestBody WorkStatus update) {
        var next = update.status();
        if (update.version() == null || (next != BoardTicket.Status.IN_PROGRESS && next != BoardTicket.Status.PAUSED))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Expected version and work status");
        // Serialize with normal edits through commit, without invoking timer transitions.
        return timer.retire(() -> {
            boards.findById(boardId).filter(ProjectBoard::isEnabled)
                    .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
            var ticket = tickets.findById(id).filter(t -> boardId.equals(t.getBoardId()) && t.getDeletedAtMs() == null)
                    .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
            if (!update.version().equals(ticket.getVersion()) || timer.isTimingTicket(id))
                throw new ResponseStatusException(HttpStatus.CONFLICT, "Ticket changed or timer running");
            var from = ticket.getStatus();
            if (from == next) return ticket;
            if (next == BoardTicket.Status.PAUSED ? from != BoardTicket.Status.IN_PROGRESS
                    : from != BoardTicket.Status.TODO && from != BoardTicket.Status.PAUSED)
                throw new ResponseStatusException(HttpStatus.CONFLICT, "Invalid work transition");
            var rows = tickets.findByBoardIdAndDeletedAtMsIsNullOrderByTicketNumber(boardId);
            ticket.setLaneOrder(firstPosition(rows, next, Location.BOTTOM, 1));
            ticket.setStatus(next);
            return tickets.save(ticket);
        });
    }

    @PutMapping("/{boardId}/tickets")
    public BoardTicket saveRequest(@PathVariable String boardId, @RequestBody com.fasterxml.jackson.databind.JsonNode body)
            throws com.fasterxml.jackson.core.JsonProcessingException {
        var edit = json.treeToValue(body, Edit.class);
        synchronized (timer) {
            return saveLocked(boardId, edit, body.has("parentId"));
        }
    }

    BoardTicket save(String boardId, Edit edit) throws com.fasterxml.jackson.core.JsonProcessingException {
        synchronized (timer) {
            return saveLocked(boardId, edit, true);
        }
    }

    private BoardTicket saveLocked(String boardId, Edit edit, boolean parentSpecified)
            throws com.fasterxml.jackson.core.JsonProcessingException {
        timer.expire();
        var board = boards.findById(boardId).filter(ProjectBoard::isEnabled)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        if (edit.title() == null || edit.title().isBlank() ||
                edit.status() == null || edit.priority() < 0 || edit.priority() > 3 ||
                (edit.estimatedMinutes() != null && edit.estimatedMinutes() < 1) ||
                (edit.checklist() != null && edit.checklist().stream().anyMatch(
                        c -> c == null || c.title() == null || c.title().isBlank() ||
                                (c.points() != null && (c.points() < 1 || c.points() > 3)))))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid ticket");
        BoardTicket ticket;
        var existing = tickets.findByBoardIdAndDeletedAtMsIsNullOrderByTicketNumber(boardId);
        if (edit.id() == null) {
            ticket = new BoardTicket();
            ticket.setId(UUID.randomUUID().toString());
            ticket.setBoardId(boardId);
            ticket.setTicketNumber(tickets.nextNumber(boardId));
        } else {
            ticket = tickets.findById(edit.id()).filter(t -> t.getDeletedAtMs() == null && boardId.equals(t.getBoardId()))
                    .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
            if (!ticket.getVersion().equals(edit.version()))
                throw new ResponseStatusException(HttpStatus.CONFLICT, "Ticket changed");
        }
        if (edit.title().length() > 200 && !edit.title().equals(ticket.getTitle()))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Title too long");
        String parentId = parentSpecified ? edit.parentId() : ticket.getParentId();
        // Only top-level tickets on this board can own other tickets.
        if (parentId != null && (parentId.equals(ticket.getId())
                || existing.stream().noneMatch(t -> parentId.equals(t.getId()) && t.getParentId() == null)
                || existing.stream().anyMatch(t -> ticket.getId().equals(t.getParentId()))))
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Invalid parent ticket");
        var affected = new java.util.ArrayList<BoardTicket>();
        long earned = score(ticket, edit, existing, affected);
        boolean detached = ticket.getParentId() != null && parentId == null;
        ticket.setParentId(parentId);
        if (ticket.getStatus() != edit.status() || detached) {
            var location = edit.status() == BoardTicket.Status.DONE ? Location.TOP : Location.BOTTOM;
            ticket.setLaneOrder(firstPosition(existing, edit.status(), location, 1));
        }
        ticket.setTitle(edit.title().trim());
        ticket.setNotes(edit.notes());
        ticket.setPriority(edit.priority());
        ticket.setEstimatedMinutes(edit.estimatedMinutes() == null ? 10 : edit.estimatedMinutes());
        if (affected.isEmpty()) return timer.transition(board, ticket, edit.status(), edit.resume(), List.of(), earned);
        // Only a Done transition can cover linked tickets. Save all coverage
        // changes in the same transaction as the parent's completion event.
        return timer.retire(() -> {
            tickets.saveAll(affected);
            return timer.transition(board, ticket, edit.status(), edit.resume(), List.of(), earned);
        });
    }

    private static int leafPoints(Integer minutes) {
        return minutes == null || minutes <= 10 ? 1 : minutes <= 30 ? 2 : 3;
    }

    private List<Check> checks(BoardTicket ticket) throws com.fasterxml.jackson.core.JsonProcessingException {
        return ticket.getChecklist() == null ? List.of() : List.of(json.readValue(ticket.getChecklist(), Check[].class));
    }

    // Coverage travels with unfinished work, even when it leaves its parent.
    private long score(BoardTicket ticket, Edit edit, List<BoardTicket> existing, List<BoardTicket> affected)
            throws com.fasterxml.jackson.core.JsonProcessingException {
        boolean wasDone = ticket.getStatus() == BoardTicket.Status.DONE;
        boolean finishing = !wasDone && edit.status() == BoardTicket.Status.DONE;
        boolean reopening = wasDone && edit.status() != BoardTicket.Status.DONE;
        if (reopening) ticket.setCovered(false);

        var before = checks(ticket);
        var current = edit.checklist() == null ? List.<Check>of() : edit.checklist();
        var saved = new java.util.ArrayList<Check>();
        long earned = 0;
        // Existing checks can only be removed through the versioned recycle
        // and pop-out endpoints. Older clients preserve order but omit IDs.
        if (current.size() < before.size())
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Reload the checklist");
        for (int i = 0; i < current.size(); i++) {
            Check item = current.get(i);
            Check old = i < before.size() ? before.get(i) : null;
            if (old != null && (!old.title().equals(item.title()) ||
                    (item.id() != null && !item.id().equals(old.id()))))
                throw new ResponseStatusException(HttpStatus.CONFLICT, "Checklist changed");
            if (old == null && item.title().length() > 200)
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Subtask title too long");
            String id = old != null && old.id() != null ? old.id() : UUID.randomUUID().toString();
            boolean checked = old != null && old.done();
            boolean covered = old != null && old.covered() && !reopening;
            if (!checked && !covered && (item.done() || finishing)) earned += item.points();
            saved.add(new Check(item.title(), item.done(), item.points(), id, !item.done() && (finishing || covered)));
        }
        ticket.setChecklist(json.writeValueAsString(saved));
        if (!finishing) return earned;

        boolean hasParts = !saved.isEmpty();
        for (var child : existing) {
            if (!ticket.getId().equals(child.getParentId())) continue;
            hasParts = true;
            if (child.getStatus() == BoardTicket.Status.DONE) continue;
            var parts = checks(child);
            if (parts.isEmpty()) {
                if (Boolean.TRUE.equals(child.getCovered())) continue;
                earned += leafPoints(child.getEstimatedMinutes());
                child.setCovered(true);
            } else {
                var updated = new java.util.ArrayList<Check>();
                for (var part : parts) {
                    if (!part.done() && !part.covered()) earned += part.points();
                    updated.add(new Check(part.title(), part.done(), part.points(), part.id(), !part.done()));
                }
                child.setChecklist(json.writeValueAsString(updated));
            }
            affected.add(child);
        }
        if (!hasParts && !Boolean.TRUE.equals(ticket.getCovered())) earned += leafPoints(edit.estimatedMinutes());
        return earned;
    }
}
