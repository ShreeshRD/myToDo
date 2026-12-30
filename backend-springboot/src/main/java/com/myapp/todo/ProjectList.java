package com.myapp.todo;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;

@Entity
public class ProjectList {
    @Id
    private Long id;
    @Column(columnDefinition = "TEXT", nullable = false)
    private String names;

    protected ProjectList() {}

    public ProjectList(String names) {
        this.id = 1L;
        this.names = names;
    }

    public String getNames() { return names; }
}
