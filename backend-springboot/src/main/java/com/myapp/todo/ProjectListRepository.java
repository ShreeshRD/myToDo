package com.myapp.todo;

import org.springframework.data.jpa.repository.JpaRepository;

public interface ProjectListRepository extends JpaRepository<ProjectList, Long> {}
