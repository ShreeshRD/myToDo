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

    public ProjectListService(ProjectListRepository repository, ObjectMapper mapper) {
        this.repository = repository;
        this.mapper = mapper;
    }

    public synchronized List<String> initialize(List<String> names) {
        return repository.findById(1L).map(this::decode).orElseGet(() -> save(names));
    }

    public synchronized List<String> save(List<String> names) {
        if (names == null || names.stream().anyMatch(n -> n == null || n.isBlank() || !n.equals(n.trim()))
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

    private List<String> decode(ProjectList list) {
        try {
            return mapper.readValue(list.getNames(), new TypeReference<List<String>>() {});
        } catch (JsonProcessingException e) {
            throw new IllegalStateException("Cannot decode projects", e);
        }
    }
}
