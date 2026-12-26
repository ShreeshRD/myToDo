package com.myapp.todo;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

import java.util.HashSet;
import java.util.List;

@Service
public class ProjectListService {
    private final ProjectListRepository repository;
    private final ObjectMapper mapper;

    public ProjectListService(ProjectListRepository repository, ObjectMapper mapper, TodoItemRepository tasks) {
        this.tasks = tasks;
        this.repository = repository;
        this.mapper = mapper;
    }

    @org.springframework.transaction.annotation.Transactional
    public synchronized List<String> initialize(List<String> names) {
        // Older clients could create a project using the unassigned sentinel.
        var existing = repository.findById(1L).map(this::decode);
        List<String> initial = existing.orElse(names);
        if (initial != null && initial.contains("None")) {
            initial = initial.stream().filter(n -> !"None".equals(n)).toList();
            return persist(initial);
        }
        return existing.isPresent() ? initial : persist(initial);
    }

    @org.springframework.transaction.annotation.Transactional
    public synchronized List<String> save(List<String> names) {
        var previous = repository.findById(1L).map(this::decode);
        if (previous.isPresent() && names != null) {
            // Freeze history both on removal and on reuse of a legacy deleted name.
            var changed = new HashSet<>(previous.get());
            for (String name : names) {
                if (!changed.add(name)) changed.remove(name);
            }
            changed.remove("None");
            if (!changed.isEmpty()) tasks.archiveProjects(changed);
        }
        return persist(names);
    }

    private List<String> persist(List<String> names) {
        if (names == null || names.stream().anyMatch(n -> n == null || "None".equals(n) || n.isBlank() || !n.equals(n.trim()))
                || new HashSet<>(names).size() != names.size()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid project list");
        }
        try {
            repository.save(new ProjectList(mapper.writeValueAsString(names)));
            return names;
        } catch (JsonProcessingException e) {
            throw new IllegalStateException("Cannot encode projects", e);
        }
    }

    private final TodoItemRepository tasks;
    @org.springframework.beans.factory.annotation.Autowired private BoardRepository boards;
    @org.springframework.beans.factory.annotation.Autowired private WorkTimer timer;

    public List<String> currentNames() {
        return repository.findById(1L).map(this::decode).orElse(List.of());
    }

    @org.springframework.beans.factory.annotation.Autowired
    private TodoService todos;

    public synchronized List<String> edit(List<String> previous, List<String> names, String remove, boolean deleteIncomplete) {
        return timer.retire(() -> editLocked(previous, names, remove, deleteIncomplete));
    }

    private List<String> editLocked(List<String> previous, List<String> names, String remove, boolean deleteIncomplete) {
        var current = repository.findById(1L).map(this::decode).orElseThrow(
                () -> new ResponseStatusException(HttpStatus.CONFLICT));
        if (!current.equals(previous)) throw new ResponseStatusException(HttpStatus.CONFLICT, "Reload projects");
        if (remove == null) {
            if (names == null || !names.containsAll(current)) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
            return save(names);
        }
        if (!current.remove(remove) || "None".equals(remove)) throw new ResponseStatusException(HttpStatus.CONFLICT);
        boards.findByProject(remove).ifPresent(board -> {
            timer.pauseBoard(board.getId());
            board.setEnabled(false);
            board.setArchivedName(remove);
            board.setProject(null);
            boards.save(board);
        });
        for (var task : tasks.findByCategoryAndCompleteFalse(remove)) {
            if (deleteIncomplete) todos.deleteTask(task.getId());
            else task.setCategory("None");
        }
        tasks.unassignRecycled(remove);
        return save(current);
    }

    @org.springframework.transaction.annotation.Transactional
    public synchronized List<String> rename(String oldName, String newName) {
        List<String> names = repository.findById(1L).map(this::decode).orElseThrow(
                () -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        int index = names.indexOf(oldName);
        if (index < 0 || "None".equals(oldName) || "None".equals(newName)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid project");
        }
        if (oldName.equals(newName)) return names;
        names.set(index, newName);
        persist(names);
        tasks.archiveProjects(java.util.Set.of(newName));
        tasks.renameProject(oldName, newName);
        boards.findByProject(oldName).ifPresent(board -> {
            board.setProject(newName);
            tasks.findByBoardId(board.getId()).forEach(summary -> summary.setName(newName));
        });
        return names;
    }

    private List<String> decode(ProjectList list) {
        try {
            return mapper.readValue(list.getNames(), new TypeReference<List<String>>() {});
        } catch (JsonProcessingException e) {
            throw new IllegalStateException("Cannot decode projects", e);
        }
    }
}
