package com.myapp.todo;

import org.springframework.web.bind.annotation.*;
import java.util.List;

@RestController
@RequestMapping("/todo/project-list")
public class ProjectListController {
    private final ProjectListService service;

    public ProjectListController(ProjectListService service) { this.service = service; }

    @PostMapping("/initialize")
    public synchronized List<String> initialize(@RequestBody List<String> names) { return service.initialize(names); }

    public record RenameRequest(String oldName, String newName) {}

    @PutMapping("/rename")
    public synchronized List<String> rename(@RequestBody RenameRequest request) {
        return service.rename(request.oldName(), request.newName());
    }

    public record Edit(List<String> previous, List<String> names, String remove, boolean deleteIncomplete) {}

    @PutMapping
    public synchronized List<String> save(@RequestBody Edit edit) {
        return service.edit(edit.previous(), edit.names(), edit.remove(), edit.deleteIncomplete());
    }
}
