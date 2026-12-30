package com.myapp.todo;

import com.fasterxml.jackson.annotation.JsonFormat;
import com.fasterxml.jackson.annotation.JsonIgnore;
import jakarta.persistence.Entity;
import jakarta.persistence.Convert;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import lombok.Getter;
import lombok.Setter;

import java.time.LocalDate;

@Getter
@Setter
@Entity
public class TodoItem {
    @JsonFormat(pattern = "yyyy-MM-dd")
    @Convert(converter = LocalDateStringConverter.class)
    private LocalDate taskDate;
    private Integer dayOrder;
    @Id
    @GeneratedValue(strategy = GenerationType.AUTO)
    private Long id;
    private String category;
    private String name;
    private boolean complete;
    private RepeatPattern repeatType;
    private Integer repeatDuration;
    private Integer priority;
    private boolean inProgress;
    private boolean longTerm;
    // Stable id shared with offline clients (Android); server ids are not known offline.
    // Unique through an index SyncBackfill creates: SQLite cannot add a UNIQUE column to an existing table.
    private String uuid;
    // Epoch millis of the last change on whichever client made it; decides last write wins
    private Long updatedAt;
    // Server time this row was last written. The pull cursor filters on this, not on updatedAt:
    // an offline client pushes an updatedAt from when the edit happened, which can be older
    // than a cursor another client already holds.
    @JsonIgnore
    private Long syncedAt;
    // Tombstone so sync clients learn about deletions; Boolean because pre-existing rows hold NULL
    private Boolean deleted;
    // Minutes before assignedTime to notify; null means no reminder
    private Integer reminderMinutesBefore;

    public TodoItem() {
    }

    public TodoItem(LocalDate taskDate, Integer dayOrder, String category, String name) {
        this.taskDate = taskDate;
        this.dayOrder = dayOrder;
        this.category = category;
        this.name = name;
        this.complete = false;
        this.deleted = false;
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

    // Completing a task through /todo/update overwrites assignedTime with the completion time.
    // These keep the time it was scheduled for, so un-ticking can put it back.
    @JsonIgnore
    @Convert(converter = LocalTimeStringConverter.class)
    private java.time.LocalTime scheduledTime;
    // True while assignedTime holds a completion time; Boolean because pre-existing rows hold NULL
    @JsonIgnore
    private Boolean completionStamped;

    /** Records completion at {@code now}, remembering the scheduled time the first time. */
    public void stampCompletion(java.time.LocalTime now) {
        if (!Boolean.TRUE.equals(completionStamped)) {
            scheduledTime = assignedTime;
            completionStamped = true;
        }
        assignedTime = now;
    }

    /** Puts back the scheduled time that {@link #stampCompletion} replaced, if any. */
    public void restoreScheduledTime() {
        if (Boolean.TRUE.equals(completionStamped)) {
            assignedTime = scheduledTime;
            clearCompletionStamp();
        }
    }

    /** Call when assignedTime is set deliberately, so it is no longer treated as a completion time. */
    public void clearCompletionStamp() {
        scheduledTime = null;
        completionStamped = false;
    }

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

    public String getUuid() {
        return uuid;
    }

    public void setUuid(String uuid) {
        this.uuid = uuid;
    }

    public Long getUpdatedAt() {
        return updatedAt;
    }

    public void setUpdatedAt(Long updatedAt) {
        this.updatedAt = updatedAt;
    }

    public boolean isDeleted() {
        return Boolean.TRUE.equals(deleted);
    }

    public void setDeleted(boolean deleted) {
        this.deleted = deleted;
    }

    public Integer getReminderMinutesBefore() {
        return reminderMinutesBefore;
    }

    public void setReminderMinutesBefore(Integer reminderMinutesBefore) {
        this.reminderMinutesBefore = reminderMinutesBefore;
    }
}
