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
    @com.fasterxml.jackson.annotation.JsonIgnore private Long deletedAtMs;
    @com.fasterxml.jackson.annotation.JsonIgnore private String deletedWith;
    @com.fasterxml.jackson.annotation.JsonIgnore private Integer checkIndex;
    private int ticketNumber;
    private String title;
    @Column(columnDefinition = "TEXT") private String notes;
    @Column(columnDefinition = "TEXT") private String checklist;
    private int priority = 1; // Low for bulk additions and popped-out subtasks
    private Integer estimatedMinutes;
    private long timeTaken;
    private Long lastDoneAt;
    @com.fasterxml.jackson.annotation.JsonIgnore private Boolean covered;
    @com.fasterxml.jackson.annotation.JsonIgnore private String checkId;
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
    List<BoardTicket> findByBoardIdAndDeletedAtMsIsNullOrderByTicketNumber(String boardId);
    List<BoardTicket> findByDeletedWith(String id);
    List<BoardTicket> findByDeletedAtMsGreaterThanAndDeletedWithIsNullOrderByDeletedAtMsDesc(long cutoff);

    @org.springframework.data.jpa.repository.Query("select coalesce(max(t.ticketNumber), 0) + 1 from BoardTicket t where t.boardId = :boardId")
    int nextNumber(@org.springframework.data.repository.query.Param("boardId") String boardId);
}
