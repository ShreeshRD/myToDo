package com.myapp.todo;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;
import java.util.UUID;
import java.util.stream.StreamSupport;

@RestController
@RequestMapping("/todo/boards")
public class BoardController {
    private final BoardRepository boards;
    private final TicketRepository tickets;
    private final WorkTimer timer;
    private final ProjectListService projects;
    private final ObjectMapper json;

    public BoardController(BoardRepository boards, TicketRepository tickets, WorkTimer timer,
                           ProjectListService projects, ObjectMapper json) {
        this.boards = boards;
        this.tickets = tickets;
        this.timer = timer;
        this.projects = projects;
        this.json = json;
    }

    public record Settings(String project, boolean enabled) {}
    public record Check(String title, boolean done) {}
    public record Edit(String id, Long version, String title, String notes, int priority,
                       Integer estimatedMinutes, BoardTicket.Status status, List<Check> checklist) {}
    public record Board(String id, String project, boolean enabled, List<BoardTicket> tickets) {}

    @GetMapping("/timer")
    public WorkTimer.Active active() { return timer.active(); }

    @PostMapping("/timer/{id}/pause")
    public void pause(@PathVariable String id) { timer.pause(id); }

    @GetMapping
    public List<Board> list() {
        timer.expire();
        return StreamSupport.stream(boards.findAll().spliterator(), false)
                .filter(b -> b.getProject() != null)
                .map(b -> new Board(b.getId(), b.getProject(), b.isEnabled(),
                        b.isEnabled() ? tickets.findByBoardIdOrderByTicketNumber(b.getId()) : List.of()))
                .toList();
    }

    @PutMapping
    public synchronized ProjectBoard configure(@RequestBody Settings settings) {
        if (settings.project() == null || !projects.currentNames().contains(settings.project()))
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Project not found");
        var board = boards.findByProject(settings.project()).orElseGet(() -> {
            var created = new ProjectBoard();
            created.setId(UUID.randomUUID().toString());
            created.setProject(settings.project());
            return created;
        });
        if (!settings.enabled()) timer.pauseBoard(board.getId());
        board.setEnabled(settings.enabled());
        return boards.save(board);
    }

    @PutMapping("/{boardId}/tickets")
    public synchronized BoardTicket save(@PathVariable String boardId, @RequestBody Edit edit)
            throws com.fasterxml.jackson.core.JsonProcessingException {
        timer.expire();
        var board = boards.findById(boardId).filter(ProjectBoard::isEnabled)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        if (edit.title() == null || edit.title().isBlank() || edit.title().length() > 200 ||
                edit.status() == null || edit.priority() < 0 || edit.priority() > 3 ||
                (edit.estimatedMinutes() != null && edit.estimatedMinutes() < 1) ||
                (edit.checklist() != null && edit.checklist().stream().anyMatch(
                        c -> c == null || c.title() == null || c.title().isBlank())))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid ticket");
        BoardTicket ticket;
        if (edit.id() == null) {
            ticket = new BoardTicket();
            ticket.setId(UUID.randomUUID().toString());
            ticket.setBoardId(boardId);
            ticket.setTicketNumber(tickets.findByBoardIdOrderByTicketNumber(boardId).size() + 1);
        } else {
            ticket = tickets.findById(edit.id()).filter(t -> boardId.equals(t.getBoardId()))
                    .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
            if (!ticket.getVersion().equals(edit.version()))
                throw new ResponseStatusException(HttpStatus.CONFLICT, "Ticket changed");
        }
        ticket.setTitle(edit.title().trim());
        ticket.setNotes(edit.notes());
        ticket.setPriority(edit.priority());
        ticket.setEstimatedMinutes(edit.estimatedMinutes());
        ticket.setChecklist(json.writeValueAsString(edit.checklist() == null ? List.of() : edit.checklist()));
        return timer.transition(board, ticket, edit.status());
    }
}
