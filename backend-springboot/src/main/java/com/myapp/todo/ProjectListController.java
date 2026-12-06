package com.myapp.todo;

import org.springframework.web.bind.annotation.*;
import java.util.List;

@RestController
@RequestMapping("/todo/project-list")
public class ProjectListController {
    private final ProjectListService service;

    public ProjectListController(ProjectListService service) { this.service = service; }

    @PostMapping("/initialize")
    public List<String> initialize(@RequestBody List<String> names) { return service.initialize(names); }

    @PutMapping
    public List<String> save(@RequestBody List<String> names) { return service.save(names); }
}
