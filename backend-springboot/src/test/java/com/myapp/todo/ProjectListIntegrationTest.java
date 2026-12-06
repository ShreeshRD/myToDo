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
