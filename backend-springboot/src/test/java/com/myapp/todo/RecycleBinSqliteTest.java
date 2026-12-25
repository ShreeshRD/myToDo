package com.myapp.todo;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;

import static org.assertj.core.api.Assertions.assertThat;

// SQLite and H2 generate different SQL for bulk writes on filtered entities.
@ActiveProfiles("test")
@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:sqlite:file:recycle_bin_tests?mode=memory&cache=shared",
        "spring.datasource.driverClassName=org.sqlite.JDBC",
        "spring.jpa.database-platform=org.hibernate.community.dialect.SQLiteDialect"
})
class RecycleBinSqliteTest {
    @Autowired TodoItemRepository tasks;
    @Autowired ProjectListService projects;
    @Autowired TodoService todos;
    @Autowired RecycleBinService bin;
    @Autowired SubtaskRepository checklist;
    @Autowired TaskEventService activity;

    @Test
    void projectDeleteRetainsTaskAndChildrenUntilRestored() {
        var names = projects.initialize(List.of("Travel"));
        var task = new TodoItem(LocalDate.now(), 1, "Travel", "Book train");
        task.setDescription("Window seat");
        task.setEstimatedMinutes(15);
        task.setTimeTaken(123456L);
        task.setInProgress(true);
        long id = tasks.save(task).getId();
        checklist.save(new Subtask(id, "Select seat", 1));
        activity.record(id, "CREATED", "Created");

        projects.edit(names, null, "Travel", true);
        assertThat(tasks.findById(id)).isEmpty();
        assertThat(tasks.markCompleteIfOpen(id, LocalDateTime.now())).isZero();
        assertThat(checklist.countByTaskId(id)).isZero();
        assertThat(activity.listForTask(id)).isEmpty();
        var entry = bin.list().stream().filter(row -> row.id() == id).findFirst().orElseThrow();
        todos.deleteTask(id);
        bin.restore(id, entry.deletedAt());

        var restored = tasks.findById(id).orElseThrow();
        assertThat(restored.getDescription()).isEqualTo("Window seat");
        assertThat(restored.getTimeTaken()).isEqualTo(123456L);
        assertThat(restored.getEstimatedMinutes()).isEqualTo(15);
        assertThat(restored.isInProgress()).isFalse();
        assertThat(checklist.countByTaskId(id)).isOne();
        assertThat(activity.listForTask(id)).hasSize(1);
        assertThat(tasks.markCompleteIfOpen(id, LocalDateTime.now())).isOne();
    }
}
