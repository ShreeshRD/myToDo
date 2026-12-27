package com.myapp.todo;

import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.Repository;
import org.springframework.data.rest.core.annotation.RepositoryRestResource;

import java.util.List;
import java.util.UUID;

@Entity
class BoardCompletion {
    @Id private String id;
    private String boardId;
    private String ticketId;
    private String completedDay;
    private Long points;

    protected BoardCompletion() {}

    BoardCompletion(BoardTicket ticket, String day, long points) {
        this.points = points;
        id = UUID.randomUUID().toString();
        boardId = ticket.getBoardId();
        ticketId = ticket.getId();
        completedDay = day;
    }
}

@RepositoryRestResource(exported = false)
interface CompletionRepository extends Repository<BoardCompletion, String> {
    interface DailyCount {
        String getBoardId();
        String getCompletedDay();
        long getTotal();
    }

    @Query("""
            select c.boardId as boardId, c.completedDay as completedDay, sum(coalesce(c.points, 1L)) as total
            from BoardCompletion c group by c.boardId, c.completedDay
            """)
    List<DailyCount> dailyCounts();
}
