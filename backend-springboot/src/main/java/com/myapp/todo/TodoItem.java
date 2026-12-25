package com.myapp.todo;

import com.fasterxml.jackson.annotation.JsonFormat;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Convert;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import lombok.Getter;
import lombok.Setter;

import java.time.LocalDate;
import java.time.LocalDateTime;

@Getter
@Setter
@Entity
@org.hibernate.annotations.SQLRestriction("deleted_at_ms is null")
public class TodoItem {
    // Only the recycle and restore queries may change this marker.
    @com.fasterxml.jackson.annotation.JsonIgnore
    @Column(name = "deleted_at_ms", updatable = false)
    private Long deletedAtMs;

    @JsonFormat(pattern = "yyyy-MM-dd")
    @Convert(converter = LocalDateStringConverter.class)
    private LocalDate taskDate;
    private Integer dayOrder;
    // A visual group has no title or independent completion state.
    private String upcomingGroup;
    @Id
    @GeneratedValue(strategy = GenerationType.AUTO)
    private Long id;
    private String category;
    // Nullable for existing SQLite rows. These markers are managed by the server.
    @com.fasterxml.jackson.annotation.JsonIgnore
    private Boolean archivedProject;
    @com.fasterxml.jackson.annotation.JsonIgnore
    private Boolean movedInUpcoming;
    private String name;
    private boolean complete;
    private RepeatPattern repeatType;
    private Integer repeatDuration;
    private Integer priority;
    private boolean inProgress;
    private boolean longTerm;

    @Column(columnDefinition = "TEXT")
    private String description;
    private LocalDateTime createdAt;
    private LocalDateTime completedAt;

    public TodoItem() {
    }

    public TodoItem(LocalDate taskDate, Integer dayOrder, String category, String name) {
        this.taskDate = taskDate;
        this.dayOrder = dayOrder;
        this.category = category;
        this.name = name;
        this.complete = false;
        this.createdAt = LocalDateTime.now();
    }

    @Override
    public String toString() {
        return String.format(
                "TodoItem[id=%d, category='%s', name='%s', complete='%b']",
                id, category, name, complete);
    }

    public LocalDate getTaskDate() {
        return taskDate;
    }

    public void setTaskDate(LocalDate taskDate) {
        this.taskDate = taskDate;
    }

    public Integer getDayOrder() {
        return dayOrder;
    }

    public void setDayOrder(Integer dayOrder) {
        this.dayOrder = dayOrder;
    }

    public String getName() {
        return name;
    }

    public void setName(String name) {
        this.name = name;
    }

    public String getCategory() {
        return category;
    }

    public void setCategory(String category) {
        if (!java.util.Objects.equals(this.category, category)) archivedProject = null;
        this.category = category;
    }

    public Long getId() {
        return id;
    }

    public void setId(Long id) {
        this.id = id;
    }

    public boolean isComplete() {
        return complete;
    }

    public void setComplete(boolean complete) {
        this.complete = complete;
    }

    public RepeatPattern getRepeatType() {
        return repeatType;
    }

    public void setRepeatType(RepeatPattern repeatType) {
        this.repeatType = repeatType;
    }

    public enum RepeatPattern {
        NONE,
        EVERY_X_DAYS,
        EVERY_X_WEEKS,
        EVERY_X_MONTHS,
        SPECIFIC_WEEKDAYS
    }

    public Integer getRepeatDuration() {
        return repeatDuration;
    }

    public void setRepeatDuration(Integer repeatDuration) {
        this.repeatDuration = repeatDuration;
    }

    public Integer getPriority() {
        return priority;
    }

    public void setPriority(Integer priority) {
        this.priority = priority;
    }

    @JsonFormat(pattern = "HH:mm:ss")
    @Convert(converter = LocalTimeStringConverter.class)
    private java.time.LocalTime assignedTime;

    public java.time.LocalTime getAssignedTime() {
        return assignedTime;
    }

    public void setAssignedTime(java.time.LocalTime assignedTime) {
        this.assignedTime = assignedTime;
    }

    public boolean isInProgress() {
        return inProgress;
    }

    public void setInProgress(boolean inProgress) {
        this.inProgress = inProgress;
    }

    public boolean isLongTerm() {
        return longTerm;
    }

    public void setLongTerm(boolean longTerm) {
        this.longTerm = longTerm;
    }

    private Long timeTaken;

    public Long getTimeTaken() {
        return timeTaken;
    }

    public void setTimeTaken(Long timeTaken) {
        this.timeTaken = timeTaken;
    }

    /**
     * Push chain bookkeeping. A pushed task is completed and a deferred clone is
     * created for the chosen date; both rows share the chain root.
     */
    private Long chainRootId;
    private Long pushedFromId;
    private Integer pushCount;

    /**
     * Optional goal link; setting it also marks the task long-term.
     */
    private Long goalId;

    private Long skillId;
    private Long practiceOccurrenceId;

    /**
     * Position within a goal's roadmap (null = not a step). A step with a null
     * {@link #taskDate} is backlog and never appears in day lists; a dated step
     * is a normal day-to-day task. Push moves this field to the clone.
     */
    private Integer roadmapOrder;

    /**
     * Explicit planned duration in minutes (null = no explicit estimate; the UI
     * then falls back to {@link #timeTaken}). Never stores milliseconds.
     */
    private Integer estimatedMinutes;
}
