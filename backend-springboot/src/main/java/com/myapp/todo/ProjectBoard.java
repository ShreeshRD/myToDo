package com.myapp.todo;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;
import org.springframework.data.repository.CrudRepository;

@Getter @Setter @Entity
public class ProjectBoard {
    @Id private String id;
    @Column(unique = true) private String project;
    private String archivedName;
    private boolean enabled;
}

@org.springframework.data.rest.core.annotation.RepositoryRestResource(exported = false)
interface BoardRepository extends CrudRepository<ProjectBoard, String> {
    java.util.Optional<ProjectBoard> findByProject(String project);
}
