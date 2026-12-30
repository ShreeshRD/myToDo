package com.myapp.todo;

import static org.assertj.core.api.Assertions.assertThat;

import com.myapp.todo.dto.SyncPushRequest;
import com.myapp.todo.dto.SyncResponse;
import com.myapp.todo.dto.TodoOperationResult;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.client.TestRestTemplate;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.web.util.UriComponentsBuilder;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
class SyncIntegrationTest {

    @LocalServerPort
    private int port;

    @Autowired
    private TestRestTemplate restTemplate;

    @Autowired
    private TodoItemRepository repository;

    @Autowired
    private org.springframework.jdbc.core.JdbcTemplate jdbc;

    @Autowired
    private RecycleBinService recycleBin;

    private String baseUrl;

    @BeforeEach
    void setUp() {
        baseUrl = "http://127.0.0.1:" + port + "/todo";
        jdbc.update("delete from todo_item"); // includes the recycle bin
        jdbc.update("delete from sync_tombstone");
    }

    private TodoItem snapshot(String uuid, String name, long updatedAt) {
        TodoItem item = new TodoItem(LocalDate.of(2026, 10, 1), null, "Home", name);
        item.setUuid(uuid);
        item.setUpdatedAt(updatedAt);
        return item;
    }

    private SyncResponse push(TodoItem... items) {
        SyncPushRequest req = new SyncPushRequest();
        req.setItems(List.of(items));
        return restTemplate.postForObject(baseUrl + "/sync/push", req, SyncResponse.class);
    }

    private SyncResponse changes(long since) {
        return restTemplate.getForObject(baseUrl + "/sync/changes?since=" + since, SyncResponse.class);
    }

    @Test
    void pushInsertsAndPullReturnsChanges() {
        String uuid = UUID.randomUUID().toString();
        SyncResponse pushed = push(snapshot(uuid, "Offline task", 1000));

        assertThat(pushed.getItems()).hasSize(1);
        assertThat(pushed.getItems().get(0).getId()).isNotNull();
        assertThat(pushed.getItems().get(0).getDayOrder()).isEqualTo(1);

        SyncResponse pulled = changes(0);
        assertThat(pulled.getItems()).extracting(TodoItem::getUuid).contains(uuid);
        assertThat(changes(pulled.getServerTime()).getItems()).isEmpty();
    }

    @Test
    void lastWriteWins() {
        String uuid = UUID.randomUUID().toString();
        push(snapshot(uuid, "v2", 2000));
        push(snapshot(uuid, "stale v1", 1000));
        assertThat(repository.findByUuid(uuid).get().getName()).isEqualTo("v2");

        push(snapshot(uuid, "v3", 3000));
        assertThat(repository.findByUuid(uuid).get().getName()).isEqualTo("v3");
    }

    @Test
    void webEditsAndDeletesReachSyncClients() {
        TodoOperationResult added = restTemplate.postForObject(
                UriComponentsBuilder.fromUriString(baseUrl + "/add")
                        .queryParam("name", "From web").queryParam("category", "Work")
                        .queryParam("taskDate", "2026-10-01").queryParam("assignedTime", "09:00:00")
                        .queryParam("reminderMinutesBefore", 10).build().toUri(),
                null, TodoOperationResult.class);
        TodoItem item = added.getItem();
        assertThat(item.getUuid()).isNotBlank();
        assertThat(item.getReminderMinutesBefore()).isEqualTo(10);
        assertThat(item.getAssignedTime()).hasToString("09:00");

        long cursor = changes(0).getServerTime();
        restTemplate.delete(baseUrl + "/delete/" + item.getId());

        List<TodoItem> tombstones = changes(cursor).getItems();
        assertThat(tombstones).hasSize(1);
        assertThat(tombstones.get(0).isDeleted()).isTrue();
        // Deleted tasks disappear from the web views
        TodoItem[] all = restTemplate.getForObject(baseUrl + "/all", TodoItem[].class);
        assertThat(all).isEmpty();
    }

    @Test
    void completingRecurringTaskViaPushCreatesNextOccurrence() {
        String uuid = UUID.randomUUID().toString();
        TodoItem task = snapshot(uuid, "Gym", 1000);
        task.setRepeatType(TodoItem.RepeatPattern.EVERY_X_DAYS);
        task.setRepeatDuration(2);
        push(task);

        task.setComplete(true);
        task.setUpdatedAt(2000L);
        SyncResponse result = push(task);

        assertThat(result.getItems()).hasSize(2);
        TodoItem next = result.getItems().get(1);
        assertThat(next.getTaskDate()).isEqualTo(LocalDate.of(2026, 10, 3));
        assertThat(next.isComplete()).isFalse();
    }

    @Test
    void completingRecurringTaskViaUpdateReturnsNextItem() {
        TodoOperationResult added = restTemplate.postForObject(
                UriComponentsBuilder.fromUriString(baseUrl + "/add")
                        .queryParam("name", "Weekly review").queryParam("category", "Work")
                        .queryParam("taskDate", "2026-10-01").queryParam("repeatType", "EVERY_X_WEEKS")
                        .queryParam("repeatDuration", 1).build().toUri(),
                null, TodoOperationResult.class);

        TodoOperationResult done = restTemplate.postForObject(
                UriComponentsBuilder.fromUriString(baseUrl + "/update")
                        .queryParam("id", added.getItem().getId()).queryParam("field", "complete")
                        .queryParam("value", "true").build().toUri(),
                null, TodoOperationResult.class);

        assertThat(done.getNextTask()).isNotNull();
        assertThat(done.getNextTask().getTaskDate()).isEqualTo(LocalDate.of(2026, 10, 8));
    }

    @Test
    void latePushOfAnOlderEditStillReachesOtherClients() throws InterruptedException {
        // Another client pulled after the edit was made but before it was pushed
        long cursor = changes(0).getServerTime();
        Thread.sleep(5);
        long editedAt = cursor - 60_000;
        String uuid = UUID.randomUUID().toString();
        push(snapshot(uuid, "Edited offline an hour ago", editedAt));

        List<TodoItem> pulled = changes(cursor).getItems();
        assertThat(pulled).extracting(TodoItem::getUuid).containsExactly(uuid);
        // Last write wins still compares the client's edit time
        assertThat(pulled.get(0).getUpdatedAt()).isEqualTo(editedAt);
    }

    @Test
    void recurringTaskCreatedAndCompletedOfflineGetsNextOccurrence() {
        TodoItem task = snapshot(UUID.randomUUID().toString(), "Water plants", 1000);
        task.setRepeatType(TodoItem.RepeatPattern.EVERY_X_DAYS);
        task.setRepeatDuration(2);
        task.setComplete(true);

        SyncResponse result = push(task);

        assertThat(result.getItems()).hasSize(2);
        TodoItem next = result.getItems().get(1);
        assertThat(next.getTaskDate()).isEqualTo(LocalDate.of(2026, 10, 3));
        assertThat(next.isComplete()).isFalse();
        // A retried push must not create it again
        assertThat(push(task).getItems()).hasSize(1);
    }

    @Test
    void untickingRestoresTheScheduledTime() {
        TodoOperationResult added = restTemplate.postForObject(
                UriComponentsBuilder.fromUriString(baseUrl + "/add")
                        .queryParam("name", "Call bank").queryParam("category", "Home")
                        .queryParam("taskDate", "2026-10-01").queryParam("assignedTime", "18:00:00")
                        .queryParam("reminderMinutesBefore", 0).build().toUri(),
                null, TodoOperationResult.class);
        long id = added.getItem().getId();

        setComplete(id, true);
        TodoItem unticked = setComplete(id, false).getItem();

        assertThat(unticked.isComplete()).isFalse();
        assertThat(unticked.getAssignedTime()).hasToString("18:00");
    }

    @Test
    void untickingOnASyncClientRestoresTheScheduledTime() {
        String uuid = UUID.randomUUID().toString();
        TodoItem task = snapshot(uuid, "Call bank", 1000);
        task.setAssignedTime(java.time.LocalTime.of(18, 0));
        long id = push(task).getItems().get(0).getId();

        // Completed on the web; the phone pulls the completion time and un-ticks with it
        TodoItem completed = setComplete(id, true).getItem();
        completed.setComplete(false);
        completed.setUpdatedAt(completed.getUpdatedAt() + 1);
        TodoItem unticked = push(completed).getItems().get(0);

        assertThat(unticked.getAssignedTime()).hasToString("18:00");
    }

    @Test
    void uuidIsUnique() {
        String uuid = UUID.randomUUID().toString();
        repository.save(snapshot(uuid, "first", 1000));
        org.junit.jupiter.api.Assertions.assertThrows(
                org.springframework.dao.DataIntegrityViolationException.class,
                () -> repository.save(snapshot(uuid, "second", 1000)));
    }

    private TodoOperationResult setComplete(long id, boolean complete) {
        return restTemplate.postForObject(
                UriComponentsBuilder.fromUriString(baseUrl + "/update")
                        .queryParam("id", id).queryParam("field", "complete")
                        .queryParam("value", complete).build().toUri(),
                null, TodoOperationResult.class);
    }

    @Test
    void webEditKeepsIdentityAndReachesSyncClients() {
        TodoOperationResult added = restTemplate.postForObject(
                UriComponentsBuilder.fromUriString(baseUrl + "/add")
                        .queryParam("name", "Draft").queryParam("category", "Work")
                        .queryParam("taskDate", "2026-10-01").build().toUri(),
                null, TodoOperationResult.class);
        TodoItem original = added.getItem();
        long cursor = changes(0).getServerTime();

        TodoOperationResult edited = restTemplate.postForObject(
                baseUrl + "/patch/" + original.getId(),
                java.util.Map.of("taskName", "Final", "category", "Home", "taskDate", "2026-10-02",
                        "priority", "2", "assignedTime", "18:30:00", "reminderMinutesBefore", "15"),
                TodoOperationResult.class);

        assertThat(edited.getItem().getId()).isEqualTo(original.getId());
        assertThat(edited.getItem().getUuid()).isEqualTo(original.getUuid());

        // Sync clients see one updated row, not a tombstone plus a new task
        List<TodoItem> delta = changes(cursor).getItems();
        assertThat(delta).hasSize(1);
        TodoItem synced = delta.get(0);
        assertThat(synced.getUuid()).isEqualTo(original.getUuid());
        assertThat(synced.isDeleted()).isFalse();
        assertThat(synced.getName()).isEqualTo("Final");
        assertThat(synced.getTaskDate()).isEqualTo(LocalDate.of(2026, 10, 2));
        assertThat(synced.getReminderMinutesBefore()).isEqualTo(15);
    }

    @Test
    void purgedTaskStillReachesClientsThatWereOffline() {
        String uuid = UUID.randomUUID().toString();
        long id = push(snapshot(uuid, "Old", 1000)).getItems().get(0).getId();
        long cursor = changes(0).getServerTime() - 1;
        restTemplate.delete(baseUrl + "/delete/" + id);
        jdbc.update("update todo_item set deleted_at_ms = 1 where id = ?", id);
        recycleBin.purgeExpired();

        assertThat(jdbc.queryForObject("select count(*) from todo_item", Integer.class)).isZero();
        List<TodoItem> items = changes(cursor).getItems();
        assertThat(items).hasSize(1);
        assertThat(items.get(0).getUuid()).isEqualTo(uuid);
        assertThat(items.get(0).isDeleted()).isTrue();
    }

    @Test
    void deletingOnThePhoneUsesTheRecycleBinAndUndoRestoresIt() {
        String uuid = UUID.randomUUID().toString();
        TodoItem task = snapshot(uuid, "Oops", 1000);
        long id = push(task).getItems().get(0).getId();
        assertThat(repository.findById(id)).isPresent();

        long later = System.currentTimeMillis() + 1000;
        task.setDeleted(true);
        task.setUpdatedAt(later);
        assertThat(push(task).getItems().get(0).isDeleted()).isTrue();
        assertThat(recycleBin.list()).extracting(RecycleBinService.Entry::id).containsExactly(id);

        // A stale edit from another device does not bring it back; the undo does
        assertThat(push(snapshot(uuid, "stale", 2000)).getItems().get(0).isDeleted()).isTrue();
        task.setDeleted(false);
        task.setUpdatedAt(later + 1);
        TodoItem restored = push(task).getItems().get(0);
        assertThat(restored.getId()).isEqualTo(id);
        assertThat(restored.isDeleted()).isFalse();
        assertThat(recycleBin.list()).isEmpty();
    }

    @Test
    void restoringFromTheRecycleBinReachesSyncClients() throws InterruptedException {
        String uuid = UUID.randomUUID().toString();
        long id = push(snapshot(uuid, "Back again", 1000)).getItems().get(0).getId();
        restTemplate.delete(baseUrl + "/delete/" + id);
        long cursor = changes(0).getServerTime();
        Thread.sleep(5);
        recycleBin.restore(id, recycleBin.list().get(0).deletedAt());

        List<TodoItem> items = changes(cursor).getItems();
        assertThat(items).hasSize(1);
        assertThat(items.get(0).isDeleted()).isFalse();
    }

    @Test
    void phoneCannotOverwriteTrackedTime() {
        String uuid = UUID.randomUUID().toString();
        TodoItem task = snapshot(uuid, "Report", 1000);
        long id = push(task).getItems().get(0).getId();
        TodoItem stored = repository.findById(id).orElseThrow();
        stored.setTimeTaken(1_500_000L);
        repository.save(stored);

        task.setName("Report v2");
        task.setUpdatedAt(System.currentTimeMillis() + 1000);
        TodoItem saved = push(task).getItems().get(0);
        assertThat(saved.getName()).isEqualTo("Report v2");
        assertThat(saved.getTimeTaken()).isEqualTo(1_500_000L);
    }

    @Test
    void nextOccurrenceKeepsTimeAndReminder() {
        TodoItem task = snapshot(UUID.randomUUID().toString(), "Standup", 1000);
        task.setRepeatType(TodoItem.RepeatPattern.EVERY_X_DAYS);
        task.setRepeatDuration(1);
        task.setAssignedTime(java.time.LocalTime.of(9, 30));
        task.setReminderMinutesBefore(15);
        task.setComplete(true);

        TodoItem next = push(task).getItems().get(1);
        assertThat(next.getAssignedTime()).hasToString("09:30");
        assertThat(next.getReminderMinutesBefore()).isEqualTo(15);
    }

    @Test
    void overlappingPushesOfANewTaskAllSucceedAndStoreItOnce() {
        String uuid = UUID.randomUUID().toString();
        SyncPushRequest request = new SyncPushRequest();
        request.setItems(List.of(snapshot(uuid, "Retried", 1000)));
        var statuses = java.util.stream.IntStream.range(0, 6)
                .mapToObj(i -> java.util.concurrent.CompletableFuture.supplyAsync(() -> restTemplate
                        .postForEntity(baseUrl + "/sync/push", request, String.class).getStatusCode().value()))
                .toList().stream().map(java.util.concurrent.CompletableFuture::join).toList();
        assertThat(statuses).containsOnly(200);
        assertThat(changes(0).getItems()).hasSize(1);
    }

    @Test
    void repositoriesAreNotExposedOverRest() {
        // Spring Data REST would bypass soft delete and sync stamps
        assertThat(restTemplate.getForEntity("http://127.0.0.1:" + port + "/api/todoItems", String.class)
                .getStatusCode().is4xxClientError()).isTrue();
    }
}
