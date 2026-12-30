package com.myapp.todo;

import com.myapp.todo.dto.ProjectCount;
import com.myapp.todo.dto.PushResult;
import com.myapp.todo.dto.TaskCounts;
import com.myapp.todo.dto.TaskQuery;
import com.myapp.todo.dto.TodoOperationResult;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.List;
import java.util.Map;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.ResponseEntity;

import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping(path = "/todo")
public class TodoRestController {

    @Autowired
    private TodoItemRepository repository; // Kept for the getAll() method as per the provided Code Edit

    @Autowired
    private TodoService todoService;

    @Autowired private UpcomingService upcoming;
    @Autowired private RecycleBinService recycleBin;

    @GetMapping("/recycle-bin")
    public List<RecycleBinService.Entry> recycledTasks() {
        return recycleBin.list();
    }

    @PostMapping("/recycle-bin/{id}/restore")
    public void restore(@PathVariable long id, @RequestParam long deletedAt) {
        recycleBin.restore(id, deletedAt);
    }

    @PostMapping("/upcoming/ungroup")
    public void ungroupUpcoming(@RequestBody UpcomingService.Ungroup request) {
        upcoming.ungroup(request);
    }

    @PostMapping("/upcoming/move")
    public void moveUpcoming(@RequestBody UpcomingService.Move move) {
        upcoming.move(move);
    }

    @GetMapping("/allbydate")
    public @ResponseBody GroupedTodoItems getAllByDate() {
        return todoService.getGroupedByDate();
    }

    @GetMapping("/all")
    public @ResponseBody Iterable<TodoItem> getAll() {
        return repository.findAll();
    }

    @PostMapping("/add")
    public @ResponseBody TodoOperationResult addItem(
            @RequestParam String category,
            @RequestParam String name,
            @RequestParam LocalDate taskDate,
            @RequestParam(required = false) TodoItem.RepeatPattern repeatType,
            @RequestParam(required = false) Integer repeatDuration,
            @RequestParam(required = false) Integer priority,
            @RequestParam(required = false) Boolean longTerm,
            @RequestParam(required = false) Long goalId,
            @RequestParam(required = false) Long skillId,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.TIME) LocalTime assignedTime,
            @RequestParam(required = false) Integer reminderMinutesBefore) {

        return todoService.addTask(category, name, taskDate, repeatType, repeatDuration, priority, longTerm, goalId, skillId,
                assignedTime, reminderMinutesBefore);
    }

    @PostMapping("/update")
    public @ResponseBody TodoOperationResult updateItem(
            @RequestParam long id,
            @RequestParam String field,
            @RequestParam String value) {
        return todoService.updateTaskField(id, field, value);
    }

    @PostMapping("/patch/{id}")
    public @ResponseBody TodoOperationResult patchItem(
            @PathVariable Long id,
            @RequestBody Map<String, String> fields) {
        return todoService.patchTask(id, fields);
    }

    @PostMapping("/push")
    public @ResponseBody PushResult pushItem(
            @RequestParam long id,
            @RequestParam String reason,
            @RequestParam(required = false) LocalDate date) {
        return todoService.pushTask(id, reason, date);
    }

    @DeleteMapping("/delete/{id}")
    public boolean delete(@PathVariable Long id) {
        return todoService.deleteTask(id);
    }

    @GetMapping("/query")
    public @ResponseBody List<TodoItem> query(@ModelAttribute TaskQuery query) {
        return todoService.queryTasks(query);
    }

    @GetMapping("/count")
    public @ResponseBody TaskCounts count(@ModelAttribute TaskQuery query) {
        return todoService.countTasks(query);
    }

    @GetMapping("/item/{id}")
    public ResponseEntity<TodoItem> getItem(@PathVariable Long id) {
        return todoService.getTask(id)
                .map(ResponseEntity::ok)
                .orElseGet(() -> ResponseEntity.notFound().build());
    }

    @GetMapping("/projects")
    public @ResponseBody List<ProjectCount> projects() {
        return todoService.getProjectCounts();
    }
}
