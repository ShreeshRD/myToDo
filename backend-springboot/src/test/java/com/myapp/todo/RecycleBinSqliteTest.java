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
    @org.springframework.transaction.annotation.Transactional
    void renamedProjectAndDiscardedDraftStayReconciledOnRestore() {
        var draft = new TodoItem(null, 1, "First", "Draft");
        draft.setGoalId(42L);
        draft.setRoadmapOrder(1);
        var saved = tasks.save(draft);
        tasks.recycle(saved.getId(), System.currentTimeMillis());
        tasks.renameProject("First", "Renamed");
        assertThat(tasks.detachRecycledDrafts(42L, LocalDate.now().toString())).isOne();
        var entry = bin.list().stream().filter(row -> row.id() == saved.getId()).findFirst().orElseThrow();
        bin.restore(entry.id(), entry.deletedAt());
        var restored = tasks.findById(saved.getId()).orElseThrow();
        assertThat(restored.getCategory()).isEqualTo("Renamed");
        assertThat(restored.getGoalId()).isNull();
        assertThat(restored.getRoadmapOrder()).isNull();
        assertThat(restored.getTaskDate()).isNotNull();
    }

    @Test
    void recycledRelationshipsAreReconciledBeforeRestore() {
        var original = tasks.save(new TodoItem(LocalDate.now(), 1, "Old", "Original"));
        var copy = new TodoItem(LocalDate.now(), 2, "Old", "Deferred");
        copy.setPushedFromId(original.getId());
        copy.setRoadmapOrder(3);
        long id = tasks.save(copy).getId();
        todos.deleteTask(id);
        tasks.releaseRecycledCopies(original.getId());
        var entry = bin.list().stream().filter(row -> row.id() == id).findFirst().orElseThrow();
        bin.restore(id, entry.deletedAt());
        assertThat(tasks.findById(original.getId()).orElseThrow().getRoadmapOrder()).isEqualTo(3);
        var restored = tasks.findById(id).orElseThrow();
        assertThat(restored.getPushedFromId()).isNull();
        assertThat(restored.getRoadmapOrder()).isNull();
        restored.setDayOrder(Integer.MAX_VALUE);
        org.assertj.core.api.Assertions.assertThatThrownBy(() -> TodoService.nextDayOrder(List.of(restored)))
                .isInstanceOf(org.springframework.web.server.ResponseStatusException.class);
    }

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
        assertThat(restored.getCategory()).isEqualTo("None");
        assertThat(restored.getDescription()).isEqualTo("Window seat");
        assertThat(restored.getTimeTaken()).isEqualTo(123456L);
        assertThat(restored.getEstimatedMinutes()).isEqualTo(15);
        assertThat(restored.isInProgress()).isFalse();
        assertThat(checklist.countByTaskId(id)).isOne();
        assertThat(activity.listForTask(id)).hasSize(1);
        assertThat(tasks.markCompleteIfOpen(id, LocalDateTime.now())).isOne();
    }
}
