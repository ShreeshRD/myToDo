package com.myapp.todo;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Objects;
import java.util.UUID;

@RestController
@RequestMapping("/todo/boards")
public class BoardRecycleController {
    private final TicketRepository tickets;
    private final BoardRepository boards;
    private final WorkTimer timer;
    private final ObjectMapper json;

    public BoardRecycleController(TicketRepository tickets, BoardRepository boards, WorkTimer timer, ObjectMapper json) {
        this.tickets = tickets;
        this.boards = boards;
        this.timer = timer;
        this.json = json;
    }

    public record Entry(String id, String name, String category, String kind, boolean complete,
                        long deletedAt, long expiresAt) {}

    @GetMapping("/recycle-bin")
    public List<Entry> list() {
        var names = new HashMap<String, String>();
        boards.findAll().forEach(b -> names.put(b.getId(), b.getProject() == null ? b.getArchivedName() : b.getProject()));
        long cutoff = System.currentTimeMillis() - RecycleBinService.RETENTION;
        return tickets.findByDeletedAtMsGreaterThanAndDeletedWithIsNullOrderByDeletedAtMsDesc(cutoff)
                .stream().map(t -> new Entry(t.getId(), t.getTitle(), names.get(t.getBoardId()),
                        t.getParentId() == null ? "Ticket" : "Subtask", t.getStatus() == BoardTicket.Status.DONE,
                        t.getDeletedAtMs(), t.getDeletedAtMs() + RecycleBinService.RETENTION)).toList();
    }

    @DeleteMapping("/{boardId}/tickets/{id}")
    public BoardTicket recycle(@PathVariable String boardId, @PathVariable String id, @RequestParam long version,
                        @RequestParam(required = false) Integer index) {
        return timer.retire(() -> {
            var ticket = tickets.findById(id).filter(t -> boardId.equals(t.getBoardId()) && t.getDeletedAtMs() == null)
                    .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
            if (ticket.getVersion() != version) throw new ResponseStatusException(HttpStatus.CONFLICT, "Ticket changed");
            long now = System.currentTimeMillis();
            if (index != null) {
                recycleCheck(ticket, index, now);
                return ticket;
            }
            var group = tickets.findByBoardIdAndDeletedAtMsIsNullOrderByTicketNumber(boardId).stream()
                    .filter(t -> id.equals(t.getId()) || id.equals(t.getParentId())).toList();
            var active = timer.active();
            if (active != null && group.stream().anyMatch(t -> t.getId().equals(active.ticketId()))) {
                timer.pause(active.id());
            }
            for (var member : group) {
                member.setDeletedAtMs(now);
                if (!id.equals(member.getId())) member.setDeletedWith(id);
            }
            return null;
        });
    }

    // A checklist row has no ticket identity. Store it as a hidden ticket so
    // it can still be recovered if its original parent is no longer available.
    private void recycleCheck(BoardTicket parent, int index, long now) {
        var checks = checks(parent);
        if (index < 0 || index >= checks.size()) throw new ResponseStatusException(HttpStatus.CONFLICT);
        var check = checks.remove(index);
        writeChecks(parent, checks);
        var row = new BoardTicket();
        row.setId(UUID.randomUUID().toString());
        row.setBoardId(parent.getBoardId());
        row.setParentId(parent.getId());
        row.setTicketNumber(tickets.nextNumber(parent.getBoardId()));
        row.setTitle(check.title());
        row.setChecklist("[]");
        row.setEstimatedMinutes(switch (check.points()) { case 3 -> 60; case 2 -> 30; default -> 10; });
        row.setStatus(check.done() ? BoardTicket.Status.DONE : BoardTicket.Status.TODO);
        row.setDeletedAtMs(now);
        row.setCheckIndex(index);
        row.setCovered(check.covered());
        row.setCheckId(check.id());
        tickets.save(row);
    }

    @PostMapping("/recycle-bin/{id}/restore")
    public void restore(@PathVariable String id, @RequestParam long deletedAt) {
        timer.retire(() -> {
            var ticket = tickets.findById(id).filter(t -> t.getDeletedWith() == null
                    && Objects.equals(t.getDeletedAtMs(), deletedAt)
                    && deletedAt > System.currentTimeMillis() - RecycleBinService.RETENTION)
                    .orElseThrow(() -> new ResponseStatusException(HttpStatus.GONE));
            if (ticket.getParentId() != null) {
                var parent = tickets.findById(ticket.getParentId()).filter(t -> t.getDeletedAtMs() == null);
                if (parent.isPresent() && ticket.getCheckIndex() != null) {
                    var checks = checks(parent.get());
                    int points = switch (ticket.getEstimatedMinutes()) { case 60 -> 3; case 30 -> 2; default -> 1; };
                    checks.add(Math.min(ticket.getCheckIndex(), checks.size()), new BoardController.Check(
                            ticket.getTitle(), ticket.getStatus() == BoardTicket.Status.DONE, points, ticket.getCheckId(), Boolean.TRUE.equals(ticket.getCovered())));
                    writeChecks(parent.get(), checks);
                    tickets.delete(ticket);
                    return null;
                }
                if (parent.isEmpty() || parent.get().getParentId() != null) ticket.setParentId(null);
                ticket.setCheckIndex(null);
                ticket.setCheckId(null);
            }
            ticket.setDeletedAtMs(null);
            for (var child : tickets.findByDeletedWith(id)) {
                child.setDeletedWith(null);
                child.setDeletedAtMs(null);
            }
            return null;
        });
    }

    private List<BoardController.Check> checks(BoardTicket ticket) {
        try {
            return new ArrayList<>(List.of(json.readValue(ticket.getChecklist(), BoardController.Check[].class)));
        } catch (JsonProcessingException e) {
            throw new IllegalStateException(e);
        }
    }

    private void writeChecks(BoardTicket ticket, List<BoardController.Check> checks) {
        try {
            ticket.setChecklist(json.writeValueAsString(checks));
        } catch (JsonProcessingException e) {
            throw new IllegalStateException(e);
        }
    }
}
