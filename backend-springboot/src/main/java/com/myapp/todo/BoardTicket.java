package com.myapp.todo;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;
import org.springframework.data.repository.CrudRepository;
import java.util.List;

@Getter @Setter @Entity
public class BoardTicket {
    public enum Status { BACKLOG, TODO, IN_PROGRESS, PAUSED, DONE }
    @Id private String id;
    private String boardId;
    private String parentId;
    private int ticketNumber;
    private String title;
    @Column(columnDefinition = "TEXT") private String notes;
    @Column(columnDefinition = "TEXT") private String checklist;
    private int priority;
    private Integer estimatedMinutes;
    private long timeTaken;
    private Long lastDoneAt;
    private Long laneOrder;

    long position() {
        if (laneOrder != null) return laneOrder;
        if (status == Status.DONE) return -(lastDoneAt == null ? (long) ticketNumber : lastDoneAt);
        return ticketNumber;
    }
    @Enumerated(EnumType.STRING) private Status status;
    @Version private Long version;
}

@org.springframework.data.rest.core.annotation.RepositoryRestResource(exported = false)
interface TicketRepository extends CrudRepository<BoardTicket, String> {
    List<BoardTicket> findByBoardIdOrderByTicketNumber(String boardId);
}
