package com.myapp.todo;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;
import org.springframework.data.repository.CrudRepository;
import java.util.List;
import java.util.Optional;

@Getter @Setter @Entity
public class WorkSession {
    @Id private String id;
    // Only the running session has a non-null slot.
    @Column(unique = true) private Integer activeSlot;
    private Long taskId;
    private String ticketId;
    private Long summaryId;
    private long startedAt;
    private long cutoff;
    private Long endedAt;
}

@org.springframework.data.rest.core.annotation.RepositoryRestResource(exported = false)
interface SessionRepository extends CrudRepository<WorkSession, String> {
    boolean existsByTaskId(long taskId);
    Optional<WorkSession> findByActiveSlot(int slot);
    List<WorkSession> findBySummaryIdOrderByStartedAt(Long summaryId);
}
