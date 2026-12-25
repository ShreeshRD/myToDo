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

    public record RenameRequest(String oldName, String newName) {}

    @PutMapping("/rename")
    public List<String> rename(@RequestBody RenameRequest request) {
        return service.rename(request.oldName(), request.newName());
    }

    @PutMapping
    public List<String> save(@RequestBody List<String> names) { return service.save(names); }
}
