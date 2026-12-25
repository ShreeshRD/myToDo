package com.myapp.todo;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

@SpringBootTest
@ActiveProfiles("test")
class ProjectListIntegrationTest {
    @Autowired ProjectListService service;
    @Autowired ProjectListRepository repository;

    @Autowired TodoItemRepository tasks;

    @Test void renamePreservesOrderAndTaskLinks() {
        service.save(List.of("Home", "Office"));
        TodoItem item = new TodoItem();
        item.setCategory("Home");
        Long id = tasks.save(item).getId();
        assertThatThrownBy(() -> service.rename("Home", "Office")).isInstanceOf(RuntimeException.class);
        assertThat(service.rename("Home", "House")).containsExactly("House", "Office");
        assertThat(tasks.findById(id).orElseThrow().getCategory()).isEqualTo("House");
    }

    @Test void reusedNamesKeepDeletedHistory() {
        service.save(List.of("Home"));
        TodoItem old = new TodoItem();
        old.setCategory("Home");
        old.setComplete(true);
        Long oldId = tasks.save(old).getId();
        service.save(List.of());
        service.save(List.of("Home"));
        TodoItem current = new TodoItem();
        current.setCategory("Home");
        current.setComplete(true);
        Long currentId = tasks.save(current).getId();
        service.rename("Home", "House");
        assertThat(tasks.findById(oldId).orElseThrow().getCategory()).isEqualTo("Home");
        assertThat(tasks.findById(currentId).orElseThrow().getCategory()).isEqualTo("House");
    }

    @Test void reservedNameCannotBeAddedOrRenamed() {
        service.initialize(List.of("Home", "None"));
        assertThatThrownBy(() -> service.save(List.of("None"))).isInstanceOf(RuntimeException.class);
        assertThatThrownBy(() -> service.rename("Home", "None")).isInstanceOf(RuntimeException.class);
        assertThat(service.initialize(List.of())).containsExactly("Home");
    }

    @Test void staleEditsCannotOverwriteRenameOrDeleteTasks() {
        var previous = service.save(List.of("Work"));
        TodoItem item = new TodoItem();
        item.setCategory("Work");
        Long id = tasks.save(item).getId();
        service.rename("Work", "Office");
        assertThatThrownBy(() -> service.edit(previous, null, "Work", true)).isInstanceOf(RuntimeException.class);
        assertThatThrownBy(() -> service.edit(previous, List.of("Work", "Home"), null, false)).isInstanceOf(RuntimeException.class);
        assertThat(tasks.findById(id).orElseThrow().getCategory()).isEqualTo("Office");
        service.edit(List.of("Office"), null, "Office", false);
        assertThat(tasks.findById(id).orElseThrow().getCategory()).isEqualTo("None");
    }

    @BeforeEach void clear() { repository.deleteAll(); }

    @Test void importsOnceAndPreservesOrderAndEmptyLists() {
        assertThat(service.initialize(List.of("Home", "Memories"))).containsExactly("Home", "Memories");
        assertThat(service.initialize(List.of("Office"))).containsExactly("Home", "Memories");
        service.save(List.of("Memories", "Home"));
        assertThat(service.initialize(List.of("Office"))).containsExactly("Memories", "Home");
        service.save(List.of());
        assertThat(service.initialize(List.of("Office"))).isEmpty();
    }

    @Test void rejectsInvalidNamesWithoutReplacingStoredList() {
        service.initialize(List.of("Home"));
        assertThatThrownBy(() -> service.save(List.of("Home", "Home"))).isInstanceOf(RuntimeException.class);
        assertThat(service.initialize(List.of())).containsExactly("Home");
    }
}
