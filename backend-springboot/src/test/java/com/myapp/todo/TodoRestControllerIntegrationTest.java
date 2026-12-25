package com.myapp.todo;

import com.myapp.todo.dto.TodoOperationResult;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.client.TestRestTemplate;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.core.ParameterizedTypeReference;
import org.springframework.http.*;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.web.util.UriComponentsBuilder;

import java.time.LocalDate;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.Objects;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Integration tests for TodoRestController.
 * Tests the full HTTP request/response cycle with an embedded H2 database.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@TestMethodOrder(MethodOrderer.OrderAnnotation.class)
class TodoRestControllerIntegrationTest {

        /**
         * Static ParameterizedTypeReference for List<TodoItem> to avoid anonymous inner
         * classes
         */
        private static final ParameterizedTypeReference<List<TodoItem>> TODO_ITEM_LIST_TYPE = new ParameterizedTypeReference<List<TodoItem>>() {
        };

        @LocalServerPort
        private int port;

        @Autowired
        private TestRestTemplate restTemplate;

        @Autowired
        private TodoItemRepository repository;

        @Autowired
        private TaskEventRepository taskEventRepository;

        @Autowired
        private SubtaskRepository subtaskRepository;

        @Autowired
        private GoalRepository goalRepository;

        private String baseUrl;

        @BeforeEach
        void setUp() {
                baseUrl = "http://127.0.0.1:" + port + "/todo";
                repository.deleteAll();
                taskEventRepository.deleteAll();
                subtaskRepository.deleteAll();
        }

        @Test
        @Order(1)
        @DisplayName("POST /todo/add - should create a new task")
        void testAddTask() {
                // Arrange
                String taskName = "Test Task";
                String category = "Work";
                LocalDate taskDate = LocalDate.now();

                java.net.URI url = UriComponentsBuilder.fromUriString(baseUrl + "/add")
                                .queryParam("name", taskName)
                                .queryParam("category", category)
                                .queryParam("taskDate", taskDate.toString())
                                .queryParam("priority", 1)
                                .queryParam("longTerm", true)
                                .build()
                                .toUri();

                // Act
                ResponseEntity<TodoOperationResult> response = restTemplate.postForEntity(
                                url, null, TodoOperationResult.class);

                // Assert
                assertThat(response.getStatusCode()).isEqualTo(HttpStatus.OK);
                assertThat(response.getBody()).isNotNull();
                assertThat(response.getBody().getItem()).isNotNull();
                assertThat(response.getBody().getItem().getName()).isEqualTo(taskName);
                assertThat(response.getBody().getItem().getCategory()).isEqualTo(category);
                assertThat(response.getBody().getItem().getId()).isNotNull();
                assertThat(response.getBody().getItem().isLongTerm()).isTrue();
        }

        @Test
        @Order(2)
        @DisplayName("GET /todo/all - should return all tasks")
        void testGetAllTasks() {
                // Arrange - Create test tasks
                createTask("Task 1", "Category1");
                createTask("Task 2", "Category2");

                // Act
                ResponseEntity<List<TodoItem>> response = restTemplate.exchange(
                                baseUrl + "/all",
                                HttpMethod.GET,
                                null,
                                TODO_ITEM_LIST_TYPE);

                // Assert
                assertThat(response.getStatusCode()).isEqualTo(HttpStatus.OK);
                assertThat(response.getBody()).isNotNull();
                assertThat(response.getBody()).hasSize(2);
        }

        @Test
        void testTaskSkillCanBeCreatedChangedAndCleared() {
                Goal skill = new Goal("Practice");
                skill.setKind(Goal.Kind.SKILL);
                Long skillId = goalRepository.save(skill).getId();
                try {
                        java.net.URI url = UriComponentsBuilder.fromUriString(baseUrl + "/add")
                                        .queryParam("name", "Practice task")
                                        .queryParam("category", "None")
                                        .queryParam("taskDate", LocalDate.now())
                                        .queryParam("skillId", skillId)
                                        .build().toUri();
                        ResponseEntity<TodoOperationResult> response = restTemplate.postForEntity(
                                        url, null, TodoOperationResult.class);
                        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.OK);
                        TodoItem task = Objects.requireNonNull(response.getBody()).getItem();
                        assertThat(task.getSkillId()).isEqualTo(skillId);
                        assertThat(task.isLongTerm()).isFalse();

                        String patchUrl = baseUrl + "/patch/" + task.getId();
                        restTemplate.postForObject(patchUrl, Map.of("skillId", "null"), TodoOperationResult.class);
                        assertThat(repository.findById(task.getId()).orElseThrow().getSkillId()).isNull();

                        restTemplate.postForObject(patchUrl, Map.of("skillId", skillId.toString()), TodoOperationResult.class);
                        assertThat(repository.findById(task.getId()).orElseThrow().getSkillId()).isEqualTo(skillId);

                        restTemplate.delete(baseUrl + "/goals/" + skillId);
                        assertThat(repository.findById(task.getId()).orElseThrow().getSkillId()).isNull();
                } finally {
                        goalRepository.deleteById(skillId);
                }
        }

        @Test
        @Order(3)
        @DisplayName("POST /todo/update - should update task field")
        void testUpdateTask() {
                // Arrange - Create a task first
                TodoItem createdTask = createTask("Original Name", "Work");
                Long taskId = createdTask.getId();

                java.net.URI updateUrl = UriComponentsBuilder.fromUriString(baseUrl + "/update")
                                .queryParam("id", taskId)
                                .queryParam("field", "taskName")
                                .queryParam("value", "Updated Name")
                                .build()
                                .toUri();

                // Act
                ResponseEntity<TodoOperationResult> response = restTemplate.postForEntity(
                                updateUrl, null, TodoOperationResult.class);

                // Assert
                assertThat(response.getStatusCode()).isEqualTo(HttpStatus.OK);
                assertThat(response.getBody()).isNotNull();
                assertThat(response.getBody().getItem().getName()).isEqualTo("Updated Name");
        }

        @Test
        @Order(4)
        @DisplayName("POST /todo/update - should mark task as complete")
        void testMarkTaskComplete() {
                // Arrange
                TodoItem createdTask = createTask("Task to complete", "Work");
                Long taskId = createdTask.getId();

                java.net.URI updateUrl = UriComponentsBuilder.fromUriString(baseUrl + "/update")
                                .queryParam("id", taskId)
                                .queryParam("field", "complete")
                                .queryParam("value", "true")
                                .build()
                                .toUri();

                // Act
                ResponseEntity<TodoOperationResult> response = restTemplate.postForEntity(
                                updateUrl, null, TodoOperationResult.class);

                // Assert
                assertThat(response.getStatusCode()).isEqualTo(HttpStatus.OK);
                assertThat(response.getBody()).isNotNull();
                assertThat(response.getBody().getItem().isComplete()).isTrue();
        }

        @Test
        @Order(5)
        @DisplayName("DELETE /todo/delete/{id} - should delete task")
        void testDeleteTask() {
                // Arrange
                TodoItem createdTask = createTask("Task to delete", "Work");
                Long taskId = createdTask.getId();

                // Act
                restTemplate.delete(baseUrl + "/delete/" + taskId);

                // Assert - Verify task is deleted
                ResponseEntity<List<TodoItem>> response = restTemplate.exchange(
                                baseUrl + "/all",
                                HttpMethod.GET,
                                null,
                                TODO_ITEM_LIST_TYPE);

                assertThat(response.getBody()).isEmpty();
        }

        @Test
        @Order(6)
        @DisplayName("GET /todo/allbydate - should return tasks grouped by date")
        void testGetAllByDate() {
                // Arrange
                createTask("Today Task", "Work");

                // Act
                ResponseEntity<GroupedTodoItems> response = restTemplate.getForEntity(
                                baseUrl + "/allbydate", GroupedTodoItems.class);

                // Assert
                assertThat(response.getStatusCode()).isEqualTo(HttpStatus.OK);
                assertThat(response.getBody()).isNotNull();
        }

        // ============================================
        // Bug Regression Tests
        // ============================================

        @Test
        @Order(7)
        @DisplayName("POST /todo/update - should update category without creating duplicate (Bug 417)")
        void testUpdateCategoryOfCompletedTask() {
                // Arrange - Create and complete a task
                TodoItem createdTask = createTask("Test Category Update", "OldProject");
                Long taskId = createdTask.getId();

                // Mark as complete
                java.net.URI completeUrl = UriComponentsBuilder.fromUriString(baseUrl + "/update")
                                .queryParam("id", taskId)
                                .queryParam("field", "complete")
                                .queryParam("value", "true")
                                .build()
                                .toUri();
                restTemplate.postForEntity(completeUrl, null, TodoOperationResult.class);

                // Act - Update category
                java.net.URI updateUrl = UriComponentsBuilder.fromUriString(baseUrl + "/update")
                                .queryParam("id", taskId)
                                .queryParam("field", "category")
                                .queryParam("value", "NewProject")
                                .build()
                                .toUri();

                ResponseEntity<TodoOperationResult> response = restTemplate.postForEntity(
                                updateUrl, null, TodoOperationResult.class);

                // Assert - Category updated, no duplicate
                assertThat(response.getStatusCode()).isEqualTo(HttpStatus.OK);
                assertThat(response.getBody()).isNotNull();
                assertThat(response.getBody().getItem().getCategory()).isEqualTo("NewProject");
                assertThat(response.getBody().getItem().isComplete()).isTrue();

                // Verify only one task exists
                ResponseEntity<List<TodoItem>> allTasks = restTemplate.exchange(
                                baseUrl + "/all",
                                HttpMethod.GET,
                                null,
                                TODO_ITEM_LIST_TYPE);
                assertThat(allTasks.getBody()).hasSize(1);
        }

        @Test
        @Order(8)
        @DisplayName("POST /todo/update - should update recurring task fields correctly (Bug 652, 802)")
        void testUpdateRecurringTaskFields() {
                // Arrange - Create task with initial values
                TodoItem createdTask = createTask("Recurring Task", "Work");
                Long taskId = createdTask.getId();

                // Act - Set repeat type
                java.net.URI repeatTypeUrl = UriComponentsBuilder.fromUriString(baseUrl + "/update")
                                .queryParam("id", taskId)
                                .queryParam("field", "repeatType")
                                .queryParam("value", "EVERY_X_DAYS")
                                .build()
                                .toUri();

                ResponseEntity<TodoOperationResult> repeatTypeResponse = restTemplate.postForEntity(
                                repeatTypeUrl, null, TodoOperationResult.class);

                // Assert repeat type
                assertThat(repeatTypeResponse.getStatusCode()).isEqualTo(HttpStatus.OK);
                assertThat(repeatTypeResponse.getBody().getItem().getRepeatType())
                                .isEqualTo(TodoItem.RepeatPattern.EVERY_X_DAYS);

                // Act - Set repeat duration
                java.net.URI repeatDurationUrl = UriComponentsBuilder.fromUriString(baseUrl + "/update")
                                .queryParam("id", taskId)
                                .queryParam("field", "repeatDuration")
                                .queryParam("value", "7")
                                .build()
                                .toUri();

                ResponseEntity<TodoOperationResult> durationResponse = restTemplate.postForEntity(
                                repeatDurationUrl, null, TodoOperationResult.class);

                // Assert repeat duration
                assertThat(durationResponse.getStatusCode()).isEqualTo(HttpStatus.OK);
                assertThat(durationResponse.getBody().getItem().getRepeatDuration()).isEqualTo(7);
        }

        @Test
        @Order(9)
        @DisplayName("POST /todo/update - should update task date correctly (Bug 756)")
        void testUpdateTaskDate() {
                // Arrange - Create a task
                TodoItem createdTask = createTask("Task to Reschedule", "Work");
                Long taskId = createdTask.getId();
                LocalDate newDate = LocalDate.now().plusDays(7);

                // Act - Update date
                java.net.URI updateUrl = UriComponentsBuilder.fromUriString(baseUrl + "/update")
                                .queryParam("id", taskId)
                                .queryParam("field", "taskDate")
                                .queryParam("value", newDate.toString())
                                .build()
                                .toUri();

                ResponseEntity<TodoOperationResult> response = restTemplate.postForEntity(
                                updateUrl, null, TodoOperationResult.class);

                // Assert
                assertThat(response.getStatusCode()).isEqualTo(HttpStatus.OK);
                assertThat(response.getBody()).isNotNull();
                assertThat(response.getBody().getItem().getTaskDate()).isEqualTo(newDate);
        }

        @Test
        @Order(10)
        @DisplayName("POST /todo/update - should update priority field")
        void testUpdatePriority() {
                // Arrange
                TodoItem createdTask = createTask("Priority Task", "Work");
                Long taskId = createdTask.getId();

                // Act
                java.net.URI updateUrl = UriComponentsBuilder.fromUriString(baseUrl + "/update")
                                .queryParam("id", taskId)
                                .queryParam("field", "priority")
                                .queryParam("value", "3")
                                .build()
                                .toUri();

                ResponseEntity<TodoOperationResult> response = restTemplate.postForEntity(
                                updateUrl, null, TodoOperationResult.class);

                // Assert
                assertThat(response.getStatusCode()).isEqualTo(HttpStatus.OK);
                assertThat(response.getBody().getItem().getPriority()).isEqualTo(3);
        }

        @Test
        @Order(11)
        @DisplayName("POST /todo/update - should update dayOrder correctly")
        void testUpdateDayOrder() {
                // Arrange
                TodoItem task1 = createTask("Task 1", "Work");
                createTask("Task 2", "Work"); // Create second task to establish ordering context

                // Act - Reorder task1 to position 3
                java.net.URI updateUrl = UriComponentsBuilder.fromUriString(baseUrl + "/update")
                                .queryParam("id", task1.getId())
                                .queryParam("field", "dayOrder")
                                .queryParam("value", "3")
                                .build()
                                .toUri();

                ResponseEntity<TodoOperationResult> response = restTemplate.postForEntity(
                                updateUrl, null, TodoOperationResult.class);

                // Assert
                assertThat(response.getStatusCode()).isEqualTo(HttpStatus.OK);
                assertThat(response.getBody().getItem().getDayOrder()).isEqualTo(3);
        }

        @Test
        @Order(12)
        @DisplayName("POST /todo/update - should update inProgress field")
        void testUpdateInProgress() {
                // Arrange
                TodoItem createdTask = createTask("In Progress Task", "Work");
                Long taskId = createdTask.getId();

                // Act
                java.net.URI updateUrl = UriComponentsBuilder.fromUriString(baseUrl + "/update")
                                .queryParam("id", taskId)
                                .queryParam("field", "inProgress")
                                .queryParam("value", "true")
                                .build()
                                .toUri();

                ResponseEntity<TodoOperationResult> response = restTemplate.postForEntity(
                                updateUrl, null, TodoOperationResult.class);

                // Assert
                assertThat(response.getStatusCode()).isEqualTo(HttpStatus.OK);
                assertThat(response.getBody().getItem().isInProgress()).isTrue();
        }

        @Test
        @Order(13)
        @DisplayName("POST /todo/update - should update longTerm field")
        void testUpdateLongTerm() {
                // Arrange
                TodoItem createdTask = createTask("Long Term Task", "Work");
                Long taskId = createdTask.getId();

                // Act
                java.net.URI updateUrl = UriComponentsBuilder.fromUriString(baseUrl + "/update")
                                .queryParam("id", taskId)
                                .queryParam("field", "longTerm")
                                .queryParam("value", "true")
                                .build()
                                .toUri();

                ResponseEntity<TodoOperationResult> response = restTemplate.postForEntity(
                                updateUrl, null, TodoOperationResult.class);

                // Assert
                assertThat(response.getStatusCode()).isEqualTo(HttpStatus.OK);
                assertThat(response.getBody().getItem().isLongTerm()).isTrue();
        }

        @Test
        @Order(14)
        @DisplayName("POST /todo/update - should update timeTaken field")
        void testUpdateTimeTaken() {
                // Arrange
                TodoItem createdTask = createTask("Timed Task", "Work");
                Long taskId = createdTask.getId();

                // Mark as in progress first, then complete with time
                java.net.URI completeUrl = UriComponentsBuilder.fromUriString(baseUrl + "/update")
                                .queryParam("id", taskId)
                                .queryParam("field", "complete")
                                .queryParam("value", "true")
                                .build()
                                .toUri();
                restTemplate.postForEntity(completeUrl, null, TodoOperationResult.class);

                // Act - Set time taken
                java.net.URI updateUrl = UriComponentsBuilder.fromUriString(baseUrl + "/update")
                                .queryParam("id", taskId)
                                .queryParam("field", "timeTaken")
                                .queryParam("value", "3600000") // 1 hour in milliseconds
                                .build()
                                .toUri();

                ResponseEntity<TodoOperationResult> response = restTemplate.postForEntity(
                                updateUrl, null, TodoOperationResult.class);

                // Assert
                assertThat(response.getStatusCode()).isEqualTo(HttpStatus.OK);
                assertThat(response.getBody().getItem().getTimeTaken()).isEqualTo(3600000L);
        }

        @Test
        @Order(15)
        @DisplayName("POST /todo/update - should return error for invalid field")
        void testUpdateInvalidField() {
                // Arrange
                TodoItem createdTask = createTask("Test Task", "Work");
                Long taskId = createdTask.getId();

                // Act
                java.net.URI updateUrl = UriComponentsBuilder.fromUriString(baseUrl + "/update")
                                .queryParam("id", taskId)
                                .queryParam("field", "invalidField")
                                .queryParam("value", "value")
                                .build()
                                .toUri();

                ResponseEntity<TodoOperationResult> response = restTemplate.postForEntity(
                                updateUrl, null, TodoOperationResult.class);

                // Assert
                assertThat(response.getStatusCode()).isEqualTo(HttpStatus.OK);
                assertThat(response.getBody().getStatus()).contains("Error");
        }

        @Test
        @Order(16)
        @DisplayName("POST /todo/update - should return error for non-existent task")
        void testUpdateNonExistentTask() {
                // Act
                java.net.URI updateUrl = UriComponentsBuilder.fromUriString(baseUrl + "/update")
                                .queryParam("id", 99999)
                                .queryParam("field", "taskName")
                                .queryParam("value", "New Name")
                                .build()
                                .toUri();

                ResponseEntity<TodoOperationResult> response = restTemplate.postForEntity(
                                updateUrl, null, TodoOperationResult.class);

                // Assert
                assertThat(response.getStatusCode()).isEqualTo(HttpStatus.OK);
                assertThat(response.getBody().getStatus()).contains("Error");
                assertThat(response.getBody().getItem()).isNull();
        }

        @Test
        @Order(17)
        @DisplayName("POST /todo/patch/{id} - should update multiple fields and keep the task id")
        void testPatchTask() {
                // Arrange
                TodoItem createdTask = createTask("Original", "Work");
                Long taskId = createdTask.getId();

                java.util.Map<String, String> fields = new java.util.LinkedHashMap<>();
                fields.put("taskName", "Patched");
                fields.put("category", "Personal");
                fields.put("priority", "3");
                fields.put("description", "Details");

                HttpHeaders headers = new HttpHeaders();
                headers.setContentType(MediaType.APPLICATION_JSON);
                HttpEntity<java.util.Map<String, String>> request = new HttpEntity<>(fields, headers);

                // Act
                ResponseEntity<TodoOperationResult> response = restTemplate.postForEntity(
                                baseUrl + "/patch/" + taskId, request, TodoOperationResult.class);

                // Assert
                assertThat(response.getStatusCode()).isEqualTo(HttpStatus.OK);
                assertThat(response.getBody()).isNotNull();
                TodoItem patched = response.getBody().getItem();
                assertThat(patched.getId()).isEqualTo(taskId);
                assertThat(patched.getName()).isEqualTo("Patched");
                assertThat(patched.getCategory()).isEqualTo("Personal");
                assertThat(patched.getPriority()).isEqualTo(3);
                assertThat(patched.getDescription()).isEqualTo("Details");
        }

        @Test
        @Order(18)
        @DisplayName("POST /todo/update - completion sets completedAt and preserves assignedTime")
        void testCompletionTimestamps() {
                // Arrange
                TodoItem createdTask = createTask("Timed completion", "Work");
                Long taskId = createdTask.getId();

                java.net.URI timeUrl = UriComponentsBuilder.fromUriString(baseUrl + "/update")
                                .queryParam("id", taskId)
                                .queryParam("field", "assignedTime")
                                .queryParam("value", "09:00:00")
                                .build()
                                .toUri();
                restTemplate.postForEntity(timeUrl, null, TodoOperationResult.class);

                java.net.URI completeUrl = UriComponentsBuilder.fromUriString(baseUrl + "/update")
                                .queryParam("id", taskId)
                                .queryParam("field", "complete")
                                .queryParam("value", "true")
                                .build()
                                .toUri();

                // Act
                ResponseEntity<TodoOperationResult> response = restTemplate.postForEntity(
                                completeUrl, null, TodoOperationResult.class);

                // Assert
                assertThat(response.getStatusCode()).isEqualTo(HttpStatus.OK);
                assertThat(response.getBody()).isNotNull();
                assertThat(response.getBody().getItem().getCompletedAt()).isNotNull();
                assertThat(response.getBody().getItem().getAssignedTime()).isEqualTo(java.time.LocalTime.of(9, 0));
        }

        @Test
        @Order(19)
        @DisplayName("GET /todo/events/{taskId} - records created, edited and completed events")
        void testTaskEventsTimeline() {
                // Arrange
                TodoItem createdTask = createTask("Timeline task", "Work");
                Long taskId = createdTask.getId();

                java.net.URI renameUrl = UriComponentsBuilder.fromUriString(baseUrl + "/update")
                                .queryParam("id", taskId)
                                .queryParam("field", "taskName")
                                .queryParam("value", "Renamed task")
                                .build()
                                .toUri();
                restTemplate.postForEntity(renameUrl, null, TodoOperationResult.class);

                java.net.URI completeUrl = UriComponentsBuilder.fromUriString(baseUrl + "/update")
                                .queryParam("id", taskId)
                                .queryParam("field", "complete")
                                .queryParam("value", "true")
                                .build()
                                .toUri();
                restTemplate.postForEntity(completeUrl, null, TodoOperationResult.class);

                // Act
                ResponseEntity<List<TaskEvent>> response = restTemplate.exchange(
                                baseUrl + "/events/" + taskId, HttpMethod.GET, null,
                                new ParameterizedTypeReference<List<TaskEvent>>() {
                                });

                // Assert
                assertThat(response.getStatusCode()).isEqualTo(HttpStatus.OK);
                assertThat(response.getBody()).isNotNull();
                assertThat(response.getBody()).extracting(TaskEvent::getType)
                                .containsExactly("CREATED", "EDITED", "COMPLETED");
                assertThat(response.getBody().get(1).getDetail()).contains("name");
        }

        @Test
        @Order(20)
        @DisplayName("Subtask checklist - CRUD, order, counts and delete cascade")
        void testSubtaskChecklist() {
                // Arrange
                TodoItem task = createTask("Checklist parent", "Work");
                Long taskId = task.getId();
                HttpHeaders headers = new HttpHeaders();
                headers.setContentType(MediaType.APPLICATION_JSON);

                // Act - add two rows
                ResponseEntity<Subtask> firstResponse = restTemplate.postForEntity(
                                baseUrl + "/subtasks/" + taskId,
                                new HttpEntity<>(java.util.Map.of("title", "First"), headers),
                                Subtask.class);
                ResponseEntity<Subtask> secondResponse = restTemplate.postForEntity(
                                baseUrl + "/subtasks/" + taskId,
                                new HttpEntity<>(java.util.Map.of("title", "Second"), headers),
                                Subtask.class);

                // Assert - appended in order
                assertThat(firstResponse.getStatusCode()).isEqualTo(HttpStatus.OK);
                assertThat(secondResponse.getBody()).isNotNull();
                Subtask first = Objects.requireNonNull(firstResponse.getBody());
                Subtask second = Objects.requireNonNull(secondResponse.getBody());
                assertThat(second.getSortOrder()).isEqualTo(1);

                ResponseEntity<List<Subtask>> listResponse = restTemplate.exchange(
                                baseUrl + "/subtasks/" + taskId, HttpMethod.GET, null,
                                new ParameterizedTypeReference<List<Subtask>>() {
                                });
                assertThat(listResponse.getBody()).extracting(Subtask::getTitle)
                                .containsExactly("First", "Second");

                // Act - check a row
                ResponseEntity<Subtask> toggled = restTemplate.exchange(
                                baseUrl + "/subtasks/item/" + first.getId(), HttpMethod.PATCH,
                                new HttpEntity<>(java.util.Map.of("done", "true"), headers),
                                Subtask.class);

                // Assert
                assertThat(toggled.getBody()).isNotNull();
                assertThat(toggled.getBody().isDone()).isTrue();

                // Act - reorder
                restTemplate.postForEntity(
                                baseUrl + "/subtasks/" + taskId + "/reorder",
                                new HttpEntity<>(Arrays.asList(second.getId(), first.getId()), headers),
                                List.class);

                // Assert - counts endpoint reflects totals
                ResponseEntity<List<com.myapp.todo.dto.SubtaskCount>> countsResponse = restTemplate.exchange(
                                baseUrl + "/subtasks/counts/all", HttpMethod.GET, null,
                                new ParameterizedTypeReference<List<com.myapp.todo.dto.SubtaskCount>>() {
                                });
                assertThat(countsResponse.getBody()).anySatisfy(count -> {
                        assertThat(count.getTaskId()).isEqualTo(taskId);
                        assertThat(count.getTotal()).isEqualTo(2);
                        assertThat(count.getDone()).isEqualTo(1);
                });

                // Deleting hides both the checklist and timeline until the task is restored.
                restTemplate.delete(baseUrl + "/delete/" + taskId);

                // Assert
                assertThat(subtaskRepository.countByTaskId(taskId)).isZero();
                assertThat(taskEventRepository.countByTaskId(taskId)).isZero();
                var entries = restTemplate.getForObject(baseUrl + "/recycle-bin", RecycleBinService.Entry[].class);
                var entry = Arrays.stream(entries).filter(e -> e.id() == taskId).findFirst().orElseThrow();
                assertThat(entry.expiresAt() - entry.deletedAt()).isEqualTo(java.time.Duration.ofDays(7).toMillis());
                String restore = baseUrl + "/recycle-bin/" + taskId + "/restore?deletedAt=";
                assertThat(restTemplate.postForEntity(restore + (entry.deletedAt() - 1), null, Void.class)
                                .getStatusCode()).isEqualTo(HttpStatus.GONE);
                assertThat(restTemplate.postForEntity(restore + entry.deletedAt(), null, Void.class)
                                .getStatusCode()).isEqualTo(HttpStatus.OK);
                assertThat(repository.findById(taskId)).isPresent();
                assertThat(subtaskRepository.countByTaskId(taskId)).isEqualTo(2);
                assertThat(taskEventRepository.countByTaskId(taskId)).isPositive();
                assertThat(restTemplate.postForEntity(restore + entry.deletedAt(), null, Void.class)
                                .getStatusCode()).isEqualTo(HttpStatus.GONE);
        }

        @Test
        void expireOnlyDeletedTasks(@Autowired RecycleBinService bin, @Autowired org.springframework.jdbc.core.JdbcTemplate jdbc) {
                Long id = createTask("Expired", "Work").getId();
                Long recent = createTask("Recoverable", "Work").getId();
                Long active = createTask("Active", "Work").getId();
                subtaskRepository.save(new Subtask(id, "Checklist", 1));
                restTemplate.delete(baseUrl + "/delete/" + id);
                restTemplate.delete(baseUrl + "/delete/" + recent);
                long deletedAt = System.currentTimeMillis() - RecycleBinService.RETENTION;
                jdbc.update("update todo_item set deleted_at_ms = ? where id = ?", deletedAt, id);
                assertThat(bin.list()).noneMatch(e -> e.id() == id);
                org.assertj.core.api.Assertions.assertThatThrownBy(() -> bin.restore(id, deletedAt))
                        .isInstanceOf(org.springframework.web.server.ResponseStatusException.class);
                bin.purgeExpired();
                assertThat(jdbc.queryForObject("select count(*) from todo_item where id = ?", Long.class, id)).isZero();
                assertThat(jdbc.queryForObject("select count(*) from subtask where task_id = ?", Long.class, id)).isZero();
                assertThat(jdbc.queryForObject("select count(*) from task_event where task_id = ?", Long.class, id)).isZero();
                assertThat(bin.list()).anyMatch(e -> e.id() == recent);
                assertThat(repository.findById(active)).isPresent();
        }

        @Test
        @Order(21)
        @DisplayName("POST /todo/push - completes original, clones unchecked checklist and records reason")
        void testPushTask() {
                // Arrange
                TodoItem task = createTask("Push parent", "Work");
                Long taskId = task.getId();
                LocalDate destination = LocalDate.now().plusDays(3);
                HttpHeaders headers = new HttpHeaders();
                headers.setContentType(MediaType.APPLICATION_JSON);

                Subtask doneRow = Objects.requireNonNull(restTemplate.postForEntity(
                                baseUrl + "/subtasks/" + taskId,
                                new HttpEntity<>(java.util.Map.of("title", "Done row"), headers),
                                Subtask.class).getBody());
                restTemplate.exchange(
                                baseUrl + "/subtasks/item/" + doneRow.getId(), HttpMethod.PATCH,
                                new HttpEntity<>(java.util.Map.of("done", "true"), headers),
                                Subtask.class);
                restTemplate.postForEntity(
                                baseUrl + "/subtasks/" + taskId,
                                new HttpEntity<>(java.util.Map.of("title", "Open row"), headers),
                                Subtask.class);

                java.net.URI pushUrl = UriComponentsBuilder.fromUriString(baseUrl + "/push")
                                .queryParam("id", taskId)
                                .queryParam("reason", "Waiting on client")
                                .queryParam("date", destination.toString())
                                .build()
                                .toUri();

                // Act
                ResponseEntity<com.myapp.todo.dto.PushResult> response = restTemplate.postForEntity(
                                pushUrl, null, com.myapp.todo.dto.PushResult.class);

                // Assert - original completed and chained
                assertThat(response.getStatusCode()).isEqualTo(HttpStatus.OK);
                com.myapp.todo.dto.PushResult body = Objects.requireNonNull(response.getBody());
                TodoItem original = body.getOriginal();
                TodoItem clone = body.getClone();
                assertThat(original.isComplete()).isTrue();
                assertThat(original.getPushCount()).isEqualTo(1);
                assertThat(original.getChainRootId()).isEqualTo(taskId);

                // Assert - clone copies fields and only unchecked subtasks
                assertThat(clone.getId()).isNotEqualTo(taskId);
                assertThat(clone.getTaskDate()).isEqualTo(destination);
                assertThat(clone.isComplete()).isFalse();
                assertThat(clone.getPushedFromId()).isEqualTo(taskId);
                assertThat(clone.getChainRootId()).isEqualTo(taskId);
                assertThat(clone.getPushCount()).isEqualTo(1);

                ResponseEntity<List<Subtask>> cloneRows = restTemplate.exchange(
                                baseUrl + "/subtasks/" + clone.getId(), HttpMethod.GET, null,
                                new ParameterizedTypeReference<List<Subtask>>() {
                                });
                assertThat(cloneRows.getBody()).extracting(Subtask::getTitle)
                                .containsExactly("Open row");

                // Assert - checked row stays with the completed original
                assertThat(subtaskRepository.countByTaskId(taskId)).isEqualTo(2);

                // Assert - original timeline records the reason and destination
                ResponseEntity<List<TaskEvent>> events = restTemplate.exchange(
                                baseUrl + "/events/" + taskId, HttpMethod.GET, null,
                                new ParameterizedTypeReference<List<TaskEvent>>() {
                                });
                assertThat(events.getBody()).anySatisfy(event -> {
                        assertThat(event.getType()).isEqualTo("PUSHED");
                        assertThat(event.getDetail()).contains("Waiting on client");
                });
        }

        @Test
        @Order(22)
        @DisplayName("Completing under a new skill preserves the original practice history")
        void practiceOwnership(@Autowired TodoItemRepository tasks, @Autowired TodoService service,
                               @Autowired SkillOccurrenceRepository history, @Autowired GoalRepository goals) {
                Goal skill = new Goal("Second skill");
                skill.setKind(Goal.Kind.SKILL);
                Long skillId = goals.save(skill).getId();
                Long prior = history.save(new SkillOccurrence(99999L, LocalDate.now(), 20, 5)).getId();
                TodoItem task = createTask("Practice", "Work");
                task.setPracticeOccurrenceId(prior);
                tasks.save(task);
                service.patchTask(task.getId(), java.util.Map.of("skillId", skillId.toString(), "complete", "true",
                                "practiceMinutes", "30", "practiceRating", "4"));
                Long current = tasks.findById(task.getId()).orElseThrow().getPracticeOccurrenceId();
                assertThat(current).isNotNull().isNotEqualTo(prior);
                assertThat(history.findById(current).orElseThrow().getGoalId()).isEqualTo(skillId);
                assertThat(history.findById(prior).orElseThrow().getGoalId()).isEqualTo(99999L);
        }

        @Test
        @DisplayName("A stale group drag cannot move another browser's new member")
        void staleGroupMove(@Autowired UpcomingService upcoming, @Autowired TodoItemRepository tasks) {
                var date = LocalDate.now();
                var first = new TodoItem(date, 1, "Work", "First");
                var second = new TodoItem(date, 2, "Work", "Second");
                first.setUpcomingGroup("shared");
                second.setUpcomingGroup("shared");
                Long id = tasks.save(first).getId();
                Long other = tasks.save(second).getId();
                var move = new UpcomingService.Move(id, date, date.plusDays(1), "shared", true, false,
                                null, null, java.util.List.of(id));
                org.assertj.core.api.Assertions.assertThatThrownBy(() -> upcoming.move(move))
                                .isInstanceOf(org.springframework.web.server.ResponseStatusException.class);
                assertThat(tasks.findById(other).orElseThrow().getTaskDate()).isEqualTo(date);
        }

        @Test
        @DisplayName("Upcoming moves protect deferred copies on reopen")
        void movedCopySurvives(@Autowired UpcomingService upcoming, @Autowired TodoItemRepository tasks,
                               @Autowired TodoService service, @Autowired TaskEventService events) {
                TodoItem original = createTask("Reopen after move", "Work");
                original.setComplete(true);
                tasks.save(original);
                var date = java.time.LocalDate.now().plusDays(1);
                TodoItem copy = new TodoItem(date, 1, "Work", "Deferred");
                copy.setPushedFromId(original.getId());
                Long id = tasks.save(copy).getId();
                upcoming.move(new UpcomingService.Move(id, date, date.plusDays(1), null, false, false, null, null, null));
                assertThat(events.countActivity(id)).isPositive();
                events.deleteForTask(id);
                service.updateTaskField(original.getId(), "complete", "false");
                assertThat(tasks.findById(original.getId()).orElseThrow().isComplete()).isFalse();
                assertThat(tasks.findById(id).orElseThrow().getTaskDate()).isEqualTo(date.plusDays(1));
        }

        @Test
        @DisplayName("POST /todo/update - uncompleting a pushed task deletes an untouched clone")
        void testUncompletePushedTaskDeletesUntouchedClone() {
                // Arrange
                TodoItem task = createTask("Push then reopen", "Work");
                Long taskId = task.getId();
                HttpHeaders headers = new HttpHeaders();
                headers.setContentType(MediaType.APPLICATION_JSON);

                java.net.URI pushUrl = UriComponentsBuilder.fromUriString(baseUrl + "/push")
                                .queryParam("id", taskId)
                                .queryParam("reason", "Later")
                                .queryParam("date", LocalDate.now().plusDays(3).toString())
                                .build()
                                .toUri();
                com.myapp.todo.dto.PushResult pushed = Objects.requireNonNull(
                                restTemplate.postForEntity(pushUrl, null, com.myapp.todo.dto.PushResult.class)
                                                .getBody());
                Long cloneId = pushed.getClone().getId();

                java.net.URI reopenUrl = UriComponentsBuilder.fromUriString(baseUrl + "/update")
                                .queryParam("id", taskId)
                                .queryParam("field", "complete")
                                .queryParam("value", "false")
                                .build()
                                .toUri();

                // Act
                ResponseEntity<TodoOperationResult> response = restTemplate.postForEntity(
                                reopenUrl, null, TodoOperationResult.class);

                // Assert
                assertThat(response.getStatusCode()).isEqualTo(HttpStatus.OK);
                assertThat(Objects.requireNonNull(response.getBody()).getWarning()).isNull();
                ResponseEntity<String> cloneLookup = restTemplate.getForEntity(
                                baseUrl + "/item/" + cloneId, String.class);
                assertThat(cloneLookup.getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);
        }

        @Test
        @Order(23)
        @DisplayName("POST /todo/update - uncompleting keeps a clone that has activity and warns")
        void testUncompletePushedTaskKeepsActiveClone() {
                // Arrange
                TodoItem task = createTask("Push then active", "Work");
                Long taskId = task.getId();

                java.net.URI pushUrl = UriComponentsBuilder.fromUriString(baseUrl + "/push")
                                .queryParam("id", taskId)
                                .queryParam("reason", "Later")
                                .queryParam("date", LocalDate.now().plusDays(3).toString())
                                .build()
                                .toUri();
                com.myapp.todo.dto.PushResult pushed = Objects.requireNonNull(
                                restTemplate.postForEntity(pushUrl, null, com.myapp.todo.dto.PushResult.class)
                                                .getBody());
                Long cloneId = pushed.getClone().getId();

                // Give the clone activity so it must be preserved
                java.net.URI completeCloneUrl = UriComponentsBuilder.fromUriString(baseUrl + "/update")
                                .queryParam("id", cloneId)
                                .queryParam("field", "timeTaken")
                                .queryParam("value", "120000")
                                .build()
                                .toUri();
                restTemplate.postForEntity(completeCloneUrl, null, TodoOperationResult.class);

                java.net.URI reopenUrl = UriComponentsBuilder.fromUriString(baseUrl + "/update")
                                .queryParam("id", taskId)
                                .queryParam("field", "complete")
                                .queryParam("value", "false")
                                .build()
                                .toUri();

                // Act
                ResponseEntity<TodoOperationResult> response = restTemplate.postForEntity(
                                reopenUrl, null, TodoOperationResult.class);

                // Assert
                assertThat(response.getStatusCode()).isEqualTo(HttpStatus.OK);
                assertThat(Objects.requireNonNull(response.getBody()).getWarning()).isNotNull();

                ResponseEntity<TodoItem> cloneLookup = restTemplate.getForEntity(
                                baseUrl + "/item/" + cloneId, TodoItem.class);
                assertThat(cloneLookup.getStatusCode()).isEqualTo(HttpStatus.OK);
                assertThat(cloneLookup.getBody()).isNotNull();
        }

        @Test
        @Order(24)
        @DisplayName("POST /todo/push - reason is required")
        void testPushTaskRequiresReason() {
                // Arrange
                TodoItem task = createTask("Push without reason", "Work");

                java.net.URI pushUrl = UriComponentsBuilder.fromUriString(baseUrl + "/push")
                                .queryParam("id", task.getId())
                                .queryParam("reason", "   ")
                                .build()
                                .toUri();

                // Act
                ResponseEntity<String> response = restTemplate.postForEntity(
                                pushUrl, null, String.class);

                // Assert
                assertThat(response.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
        }

        @Test
        @Order(25)
        @DisplayName("POST /todo/patch/{id} - estimatedMinutes set, timeline, then clear")
        void testPatchEstimatedMinutes() {
                // Arrange
                TodoItem createdTask = createTask("Estimated", "Work");
                Long taskId = createdTask.getId();

                HttpHeaders headers = new HttpHeaders();
                headers.setContentType(MediaType.APPLICATION_JSON);

                java.util.Map<String, String> setFields = new java.util.LinkedHashMap<>();
                setFields.put("estimatedMinutes", "45");

                // Act
                ResponseEntity<TodoOperationResult> setResponse = restTemplate.postForEntity(
                                baseUrl + "/patch/" + taskId,
                                new HttpEntity<>(setFields, headers), TodoOperationResult.class);

                // Assert - set
                assertThat(setResponse.getStatusCode()).isEqualTo(HttpStatus.OK);
                assertThat(setResponse.getBody()).isNotNull();
                assertThat(setResponse.getBody().getItem().getEstimatedMinutes()).isEqualTo(45);

                // Estimate edit appears on the activity timeline.
                ResponseEntity<List<TaskEvent>> eventsResponse = restTemplate.exchange(
                                baseUrl + "/events/" + taskId, HttpMethod.GET, null,
                                new ParameterizedTypeReference<List<TaskEvent>>() {
                                });
                assertThat(eventsResponse.getBody()).anyMatch(e -> e.getDetail() != null
                                && e.getDetail().contains("estimate"));

                // Act - clear
                java.util.Map<String, String> clearFields = new java.util.LinkedHashMap<>();
                clearFields.put("estimatedMinutes", "null");
                ResponseEntity<TodoOperationResult> clearResponse = restTemplate.postForEntity(
                                baseUrl + "/patch/" + taskId,
                                new HttpEntity<>(clearFields, headers), TodoOperationResult.class);

                // Assert - clear
                assertThat(clearResponse.getStatusCode()).isEqualTo(HttpStatus.OK);
                assertThat(clearResponse.getBody()).isNotNull();
                assertThat(clearResponse.getBody().getItem().getEstimatedMinutes()).isNull();
        }

        /**
         * Helper method to create a task for testing
         */
        @edu.umd.cs.findbugs.annotations.SuppressFBWarnings(value = "NP_NULL_ON_SOME_PATH_FROM_RETURN_VALUE", justification = "Objects.requireNonNull ensures non-null values in test helper method")
        private TodoItem createTask(String name, String category) {
                java.net.URI url = UriComponentsBuilder.fromUriString(baseUrl + "/add")
                                .queryParam("name", name)
                                .queryParam("category", category)
                                .queryParam("taskDate", LocalDate.now().toString())
                                .queryParam("priority", 0)
                                .build()
                                .toUri();

                ResponseEntity<TodoOperationResult> response = restTemplate.postForEntity(
                                url, null, TodoOperationResult.class);

                // Null safety check for response body
                TodoOperationResult result = response.getBody();
                Objects.requireNonNull(result, "Response body should not be null");
                TodoItem item = result.getItem();
                Objects.requireNonNull(item, "Created item should not be null");
                return item;
        }
}
