package com.myapp.todo;

import java.time.Clock;
import java.time.LocalDate;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import static com.myapp.todo.BoardTicket.Status.*;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.when;

@ActiveProfiles("test")
@SpringBootTest(properties = {
    "spring.datasource.url=jdbc:sqlite:file:board_tests?mode=memory&cache=shared",
    "spring.datasource.driverClassName=org.sqlite.JDBC",
    "spring.jpa.database-platform=org.hibernate.community.dialect.SQLiteDialect"
})
class BoardIntegrationTest {
    @MockitoBean Clock clock;
    @Autowired BoardController api;
    @Autowired WorkTimer timer;
    @Autowired SessionRepository sessions;
    @Autowired RecycleBinService bin;
    @Autowired BoardRecycleController trash;
    @Autowired org.springframework.jdbc.core.JdbcTemplate jdbc;
    @Autowired TodoService todos;
    @Autowired TodoItemRepository tasks;
    @Autowired TicketRepository tickets;
    @Autowired ProjectListService projects;

    private static final LocalDate DAY = LocalDate.of(2026, 12, 25);
    private final long midnight = DAY.plusDays(1).atStartOfDay(WorkTimer.ZONE).toInstant().toEpochMilli();

    private void now(long ms) { when(clock.millis()).thenReturn(midnight + ms); }

    private BoardTicket status(ProjectBoard board, BoardTicket ticket, BoardTicket.Status next) throws Exception {
        return api.save(board.getId(), new BoardController.Edit(ticket == null ? null : ticket.getId(),
                ticket == null ? null : ticket.getVersion(), "Build login", "Use SSO", 2, 90, next,
                List.of(new BoardController.Check("Test", false, null)), false, null));
    }

    @Test void workStatusPreservesPersonalTimerAndCreatesNoSummary() throws Exception {
        now(-120000);
        var board = api.configure(new BoardController.Settings("Work only", true, null));
        var ticket = status(board, null, TODO);
        var task = tasks.save(new TodoItem(DAY, 1, "Other", "Read"));
        timer.toggleTask(task.getId(), true);
        var session = timer.active();
        long count = tasks.count();
        now(-60000);
        var start = new BoardController.WorkStatus(ticket.getVersion(), IN_PROGRESS);
        var working = api.workStatus(board.getId(), ticket.getId(), start);
        assertThat(working.getStatus()).isEqualTo(IN_PROGRESS);
        assertThatThrownBy(() -> api.workStatus(board.getId(), ticket.getId(), start))
                .isInstanceOfSatisfying(ResponseStatusException.class,
                        e -> assertThat(e.getStatusCode()).isEqualTo(HttpStatus.CONFLICT));
        var paused = api.workStatus(board.getId(), ticket.getId(),
                new BoardController.WorkStatus(working.getVersion(), PAUSED));
        assertThat(paused.getStatus()).isEqualTo(PAUSED);
        assertThat(timer.active().id()).isEqualTo(session.id());
        assertThat(tasks.count()).isEqualTo(count);
        timer.pause(session.id());
    }

    @Test void workStatusCannotPauseATimedTicket() throws Exception {
        now(-120000);
        var board = api.configure(new BoardController.Settings("Timed work", true, null));
        var ticket = status(board, null, IN_PROGRESS);
        var session = timer.active();
        assertThatThrownBy(() -> api.workStatus(board.getId(), ticket.getId(),
                new BoardController.WorkStatus(ticket.getVersion(), PAUSED)))
                .isInstanceOfSatisfying(ResponseStatusException.class,
                        e -> assertThat(e.getStatusCode()).isEqualTo(HttpStatus.CONFLICT));
        assertThat(timer.active().id()).isEqualTo(session.id());
        timer.pause(session.id());
    }

    @Test void assignmentReadAndWorkMoveLeaveOverdueSessionAndSummaryUntouched() throws Exception {
        now(-120000);
        var board = api.configure(new BoardController.Settings("Cutoff", true, null));
        var waiting = status(board, null, TODO);
        var running = status(board, null, IN_PROGRESS);
        var session = sessions.findByActiveSlot(1).orElseThrow();
        var summary = tasks.findById(session.getSummaryId()).orElseThrow();
        now(1000);
        try {
            assertThat(api.assignments()).anyMatch(b -> b.id().equals(board.getId()));
            api.workStatus(board.getId(), waiting.getId(),
                    new BoardController.WorkStatus(waiting.getVersion(), IN_PROGRESS));
            assertThat(sessions.findById(session.getId()).orElseThrow())
                    .usingRecursiveComparison().isEqualTo(session);
            assertThat(tasks.findById(summary.getId()).orElseThrow())
                    .usingRecursiveComparison().isEqualTo(summary);
            assertThat(tickets.findById(running.getId()).orElseThrow().getStatus()).isEqualTo(IN_PROGRESS);
        } finally {
            timer.expire();
        }
    }

    @Test void countsOnlyTransitionsAndRetainsHistoryOnDisabledBoards() throws Exception {
        var board = api.configure(new BoardController.Settings("History", true, null));
        now(-120000);
        var ticket = status(board, null, TODO);
        ticket = status(board, ticket, DONE);
        now(-60000);
        ticket = status(board, ticket, DONE);
        assertThat(ticket.getLastDoneAt()).isEqualTo(midnight - 120000);
        ticket = status(board, ticket, TODO);
        ticket = status(board, ticket, DONE);
        now(1000);
        ticket = status(board, ticket, TODO);
        ticket = status(board, ticket, DONE);
        assertThat(ticket.getLastDoneAt()).isEqualTo(midnight + 1000);
        api.configure(new BoardController.Settings("History", false, null));
        var counts = api.list().stream().filter(b -> b.id().equals(board.getId())).findFirst().orElseThrow().doneCounts();
        assertThat(counts).containsEntry(DAY.toString(), 2L).containsEntry(DAY.plusDays(1).toString(), 1L);
    }

    @Test void bulkInsertionKeepsOrderAndStartsOnlyOneSession() throws Exception {
        now(-300000);
        var board = api.configure(new BoardController.Settings("Batch", true, null));
        status(board, null, TODO);
        api.bulk(board.getId(), new BoardController.Bulk(TODO, BoardController.Location.TOP, List.of("A", "B")));
        api.bulk(board.getId(), new BoardController.Bulk(TODO, BoardController.Location.BOTTOM, List.of("C", "D")));
        assertThat(tickets.findByBoardIdAndDeletedAtMsIsNullOrderByTicketNumber(board.getId()))
                .extracting(BoardTicket::getPriority).containsExactly(2, 1, 1, 1, 1);
        assertThatThrownBy(() -> api.bulk(board.getId(), new BoardController.Bulk(TODO,
                BoardController.Location.TOP, List.of("Valid", " ")))).isInstanceOf(RuntimeException.class);
        assertThat(tickets.findByBoardIdAndDeletedAtMsIsNullOrderByTicketNumber(board.getId()).stream()
                .sorted(java.util.Comparator.comparingLong(BoardTicket::position)).map(BoardTicket::getTitle))
                .containsExactly("A", "B", "Build login", "C", "D");
        api.bulk(board.getId(), new BoardController.Bulk(IN_PROGRESS, BoardController.Location.TOP, List.of("E", "F")));
        assertThat(timer.active().name()).endsWith(" E");
        timer.pause(timer.active().id());
        api.bulk(board.getId(), new BoardController.Bulk(DONE, BoardController.Location.BOTTOM, List.of("G", "H")));
        assertThat(api.list().stream().filter(b -> b.id().equals(board.getId())).findFirst().orElseThrow()
                .doneCounts()).containsEntry(DAY.toString(), 2L);
    }

    @Test void popOutAndRegroupPreservePointsAndIdentity() throws Exception {
        now(-120000);
        var board = api.configure(new BoardController.Settings("Grouping", true, null));
        var parent = api.save(board.getId(), new BoardController.Edit(null, null, "Main", "", 0, null,
                TODO, List.of(new BoardController.Check("Child", false, 2)), false, null));
        var request = new BoardController.PopOut(parent.getVersion(), 0);
        assertThat(tickets.findById(parent.getId()).orElseThrow().getPriority()).isZero();
        var child = api.popOut(board.getId(), parent.getId(), request);
        assertThat(tickets.findById(child.getId()).orElseThrow().getPriority()).isEqualTo(1);
        assertThat(child.getEstimatedMinutes()).isEqualTo(30);
        assertThat(child.getStatus()).isEqualTo(TODO);
        assertThat(tickets.findById(parent.getId()).orElseThrow().getChecklist()).isEqualTo("[]");
        assertThatThrownBy(() -> api.popOut(board.getId(), parent.getId(), request))
                .isInstanceOf(org.springframework.web.server.ResponseStatusException.class);
        var grouped = api.save(board.getId(), new BoardController.Edit(child.getId(), child.getVersion(), "Child",
                "Notes", 2, 30, PAUSED, List.of(), false, parent.getId()));
        assertThat(grouped.getParentId()).isEqualTo(parent.getId());
        var restored = api.save(board.getId(), new BoardController.Edit(grouped.getId(), grouped.getVersion(),
                "Child", grouped.getNotes(), 2, 30, PAUSED, List.of(), false, null));
        assertThat(restored.getId()).isEqualTo(child.getId());
        assertThat(restored.getNotes()).isEqualTo("Notes");
        assertThat(restored.getParentId()).isNull();
    }

    @Test void creditCompletedPointsOnlyOnceAcrossParentsAndPopOut() throws Exception {
        now(-60000);
        var board = api.configure(new BoardController.Settings("Points", true, null));
        var items = List.of(new BoardController.Check("Design", true, 3),
                new BoardController.Check("Ship", false, 2));
        var parent = api.save(board.getId(), new BoardController.Edit(null, null, "Project", "", 0, null,
                TODO, items, false, null));
        assertThat(parent.getEstimatedMinutes()).isEqualTo(10);
        var child = api.save(board.getId(), new BoardController.Edit(null, null, "Review", "", 0, 30,
                DONE, List.of(), false, parent.getId()));
        assertThat(child.getParentId()).isEqualTo(parent.getId());
        now(1000);
        parent = api.save(board.getId(), new BoardController.Edit(parent.getId(), parent.getVersion(),
                "Project", "", 0, 60, DONE, items, false, null));
        api.popOut(board.getId(), parent.getId(), new BoardController.PopOut(parent.getVersion(), 0));
        var totals = api.list().stream().filter(b -> b.id().equals(board.getId())).findFirst().orElseThrow().doneCounts();
        assertThat(totals).containsEntry(DAY.toString(), 5L).containsEntry(DAY.plusDays(1).toString(), 2L);
    }

    @Test void recycleAndRestoreBoardItems() throws Exception {
        now(-180000);
        var board = api.configure(new BoardController.Settings("Trash", true, null));
        var parent = status(board, null, TODO);
        var child = api.save(board.getId(), new BoardController.Edit(null, null, "Child", "Notes",
                2, 30, IN_PROGRESS, List.of(), false, parent.getId()));
        now(-120000);
        trash.recycle(board.getId(), parent.getId(), parent.getVersion(), null);
        assertThat(timer.active()).isNull();
        assertThat(tickets.findByBoardIdAndDeletedAtMsIsNullOrderByTicketNumber(board.getId())).isEmpty();
        var entry = trash.list().stream().filter(e -> e.id().equals(parent.getId())).findFirst().orElseThrow();
        assertThatThrownBy(() -> trash.restore(entry.id(), entry.deletedAt() - 1)).isInstanceOf(RuntimeException.class);
        trash.restore(entry.id(), entry.deletedAt());
        var restored = tickets.findById(child.getId()).orElseThrow();
        assertThat(restored.getTimeTaken()).isEqualTo(60000L);
        assertThat(restored.getStatus()).isEqualTo(PAUSED);
        assertThat(restored.getParentId()).isEqualTo(parent.getId());
        trash.recycle(board.getId(), restored.getId(), restored.getVersion(), null);
        var sub = trash.list().stream().filter(e -> e.id().equals(child.getId())).findFirst().orElseThrow();
        trash.restore(sub.id(), sub.deletedAt());
        assertThat(tickets.findById(child.getId()).orElseThrow().getNotes()).isEqualTo("Notes");
        var main = tickets.findById(parent.getId()).orElseThrow();
        var updated = trash.recycle(board.getId(), main.getId(), main.getVersion(), 0);
        assertThat(updated.getVersion()).isGreaterThan(main.getVersion());
        assertThat(tickets.findById(main.getId()).orElseThrow().getChecklist()).isEqualTo("[]");
        var check = trash.list().stream().filter(e -> "Test".equals(e.name())).findFirst().orElseThrow();
        trash.restore(check.id(), check.deletedAt());
        assertThat(tickets.findById(main.getId()).orElseThrow().getChecklist()).contains("Test");
        trash.recycle(board.getId(), main.getId(), tickets.findById(main.getId()).orElseThrow().getVersion(), null);
        long expired = System.currentTimeMillis() - RecycleBinService.RETENTION;
        jdbc.update("update board_ticket set deleted_at_ms = ? where board_id = ?", expired, board.getId());
        assertThatThrownBy(() -> trash.restore(main.getId(), expired)).isInstanceOf(RuntimeException.class);
        bin.purgeExpired();
        assertThat(tickets.findById(main.getId())).isEmpty();
        assertThat(tickets.findById(child.getId())).isEmpty();
    }

    @Test void coveredWorkSurvivesDetachAndPopOutButLaterLinksStillEarnPoints() throws Exception {
        now(-90000);
        var board = api.configure(new BoardController.Settings("Coverage", true, null));
        var parent = status(board, null, TODO);
        var child = api.save(board.getId(), new BoardController.Edit(null,null,"Linked","",0,30,TODO,
                List.of(),false,parent.getId()));
        parent = status(board, parent, DONE);
        var popped = api.popOut(board.getId(), parent.getId(), new BoardController.PopOut(parent.getVersion(),0));
        now(60000);
        for (var id : List.of(popped.getId(), child.getId())) {
            var t = tickets.findById(id).orElseThrow();
            t = api.save(board.getId(), new BoardController.Edit(id,t.getVersion(),t.getTitle(),"",0,
                    t.getEstimatedMinutes(),TODO,List.of(),false,null));
            api.save(board.getId(), new BoardController.Edit(id,t.getVersion(),t.getTitle(),"",0,
                    t.getEstimatedMinutes(),DONE,List.of(),false,null));
        }
        var late = api.save(board.getId(), new BoardController.Edit(null,null,"Later","",0,30,TODO,
                List.of(),false,parent.getId()));
        var body = new com.fasterxml.jackson.databind.ObjectMapper().createObjectNode()
                .put("id",late.getId()).put("version",late.getVersion()).put("title","Later")
                .put("status","DONE").put("estimatedMinutes",30);
        assertThat(api.saveRequest(board.getId(),body).getParentId()).isEqualTo(parent.getId());
        var totals = api.list().stream().filter(b -> b.id().equals(board.getId())).findFirst().orElseThrow().doneCounts();
        assertThat(totals).containsEntry(DAY.toString(),3L).containsEntry(DAY.plusDays(1).toString(),2L);
    }

    @Test void duplicateTitlesAndLegacyChecksAreIndependent() throws Exception {
        now(-12000);
        var board = api.configure(new BoardController.Settings("Legacy",true,null));
        var original = status(board,null,TODO);
        String longTitle = "a".repeat(201);
        original.setChecklist("[{\"title\":\"" + longTitle + "\",\"done\":false}]");
        original = tickets.save(original);
        for (boolean first : List.of(true,false)) {
            original = api.save(board.getId(),new BoardController.Edit(original.getId(),original.getVersion(),
                    "Test","",0,10,TODO,List.of(new BoardController.Check(longTitle,false,1),
                    new BoardController.Check("Test",first,1),new BoardController.Check("Test",!first,3)),false,null));
        }
        assertThat(api.list().stream().filter(b -> b.id().equals(board.getId())).findFirst().orElseThrow()
                .doneCounts()).containsEntry(DAY.toString(),4L);
    }

    @Test void globalTimerAndDailyHistory() throws Exception {
        now(-240000);
        projects.initialize(List.of("Web", "Other"));
        assertThat(api.configure(new BoardController.Settings("Independent", true, null)).isEnabled()).isTrue();
        var board = api.configure(new BoardController.Settings("Web", true, null));
        var first = status(board, null, TODO);
        assertThat(tasks.findByBoardId(board.getId())).isEmpty();
        first = status(board, first, IN_PROGRESS);
        var original = timer.active();
        var daily = tasks.findById(original.summaryId()).orElseThrow();
        assertThat(daily.isComplete()).isTrue();
        assertThat(daily.getName()).isEqualTo("Web");
        assertThat(daily.getTaskDate()).isEqualTo(DAY);
        assertThatThrownBy(() -> timer.toggleTask(daily.getId(), true)).isInstanceOf(RuntimeException.class);
        now(-180000);
        var second = status(board, null, IN_PROGRESS);
        assertThat(tickets.findById(first.getId()).orElseThrow().getStatus()).isEqualTo(IN_PROGRESS);
        assertThat(second.getStatus()).isEqualTo(IN_PROGRESS);
        first = status(board, tickets.findById(first.getId()).orElseThrow(), IN_PROGRESS);
        assertThat(timer.active().ticketId()).isEqualTo(second.getId());
        timer.pause(original.id());
        assertThat(timer.active().ticketId()).isEqualTo(second.getId());
        now(-150000);
        var normal = tasks.save(new TodoItem(DAY, 5, "Other", "Read"));
        todos.updateTaskField(normal.getId(), "inProgress", "true");
        assertThat(tasks.findById(daily.getId()).orElseThrow().getTimeTaken()).isEqualTo(90000L);
        now(-90000);
        first = api.save(board.getId(), new BoardController.Edit(first.getId(), first.getVersion(),
                first.getTitle(), first.getNotes(), 2, 90, IN_PROGRESS,
                List.of(new BoardController.Check("Test", false, null)), true, null));
        assertThat(tasks.findById(normal.getId()).orElseThrow().getTimeTaken()).isEqualTo(60000L);
        now(3600000);
        timer.recover();
        assertThat(timer.active()).isNull();
        first = tickets.findById(first.getId()).orElseThrow();
        assertThat(first.getTimeTaken()).isEqualTo(150000L);
        assertThat(first.getStatus()).isEqualTo(PAUSED);
        assertThat(tasks.findByBoardId(board.getId())).singleElement()
                .extracting(TodoItem::getTimeTaken).isEqualTo(180000L);
        first = status(board, first, IN_PROGRESS);
        now(3660000);
        first = status(board, first, DONE);
        assertThat(first.getTimeTaken()).isEqualTo(210000L);
        assertThat(tasks.findByBoardId(board.getId())).hasSize(2);
        assertThat(tasks.findByBoardIdAndTaskDate(board.getId(), DAY.plusDays(1)).orElseThrow().getTimeTaken())
                .isEqualTo(60000L);
        projects.rename("Web", "Portal");
        projects.edit(List.of("Portal", "Other"), null, "Portal", false);
        assertThat(api.list()).anyMatch(b -> "Web".equals(b.project()) && b.tickets().size() == 2);
        assertThat(tasks.findByBoardId(board.getId())).allMatch(t -> t.getName().equals("Web") && "None".equals(t.getCategory()));
        assertThat(timer.active()).isNull();
    }

    @Test void restoringDoesNotChargeTimeSpentInTheBin() {
        now(-120000);
        var task = tasks.save(new TodoItem(DAY, 1, "Other", "Read"));
        timer.toggleTask(task.getId(), true);
        now(-60000);
        todos.deleteTask(task.getId());
        assertThat(timer.active()).isNull();
        now(3600000);
        var entry = bin.list().stream().filter(row -> task.getId().equals(row.id())).findFirst().orElseThrow();
        bin.restore(entry.id(), entry.deletedAt());
        var restored = tasks.findById(entry.id()).orElseThrow();
        assertThat(restored.isInProgress()).isFalse();
        assertThat(restored.getTimeTaken()).isEqualTo(60000L);
    }

    @Test void ordinaryTaskStopsAtMidnightAndCompletion() {
        now(-60000);
        var task = tasks.save(new TodoItem(DAY, 1, "Other", "Exercise"));
        timer.toggleTask(task.getId(), true);
        now(-30000);
        timer.toggleTask(task.getId(), true);
        now(7200000);
        timer.expire();
        timer.expire();
        assertThat(timer.active()).isNull();
        assertThat(tasks.findById(task.getId()).orElseThrow().getTimeTaken()).isEqualTo(60000L);
        timer.toggleTask(task.getId(), true);
        now(7230000);
        todos.updateTaskField(task.getId(), "complete", "true");
        assertThat(timer.active()).isNull();
        var finished = tasks.findById(task.getId()).orElseThrow();
        assertThat(finished.getTimeTaken()).isEqualTo(90000L);
        todos.updateTaskField(task.getId(), "timeTaken", "999999");
        todos.patchTask(task.getId(), java.util.Map.of("timeTaken", "1", "complete", "true"));
        assertThat(tasks.findById(task.getId()).orElseThrow().getTimeTaken()).isEqualTo(90000L);
        assertThat(finished.isInProgress()).isFalse();
        assertThat(finished.isComplete()).isTrue();
    }
}
