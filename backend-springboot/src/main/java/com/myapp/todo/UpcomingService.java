package com.myapp.todo;

import java.time.LocalDate;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
public class UpcomingService {
    private final TodoItemRepository repository;

    private final org.springframework.context.ApplicationEventPublisher events;

    public UpcomingService(TodoItemRepository repository, org.springframework.context.ApplicationEventPublisher events) {
        this.events = events; this.repository = repository; }

    public record Moved(Long id, LocalDate from, LocalDate to) {}

    public record Move(long id, LocalDate from, LocalDate date, String group,
                       boolean whole, boolean reorder, Long join, Long before, List<Long> members) {}

    private ResponseStatusException stale() {
        return new ResponseStatusException(HttpStatus.CONFLICT, "Upcoming changed. Please refresh.");
    }

    private List<TodoItem> day(LocalDate date) {
        var rows = new ArrayList<>(repository.findByTaskDate(date));
        rows.sort(Comparator.comparing(TodoItem::getDayOrder, Comparator.nullsLast(Integer::compareTo)));
        return rows;
    }

    private void order(List<TodoItem> rows) {
        Map<String, Integer> sizes = new HashMap<>();
        for (var row : rows) sizes.merge(row.getUpcomingGroup(), 1, Integer::sum);
        for (int i = 0; i < rows.size(); i++) {
            var row = rows.get(i);
            row.setDayOrder(i + 1);
            if (sizes.get(row.getUpcomingGroup()) == 1) row.setUpcomingGroup(null);
        }
    }

    public record Ungroup(LocalDate date, String group) {}

    @Transactional
    public void ungroup(Ungroup request) {
        if (request.date() == null || request.group() == null || request.group().isBlank()) throw stale();
        var members = day(request.date()).stream()
            .filter(t -> request.group().equals(t.getUpcomingGroup())).toList();
        if (members.isEmpty()) throw stale();
        members.forEach(t -> t.setUpcomingGroup(null));
    }

    @Transactional
    public void move(Move move) {
        if (move.from() == null || move.date() == null || (move.whole() && move.group() == null))
            throw stale();
        var source = day(move.from());
        var target = move.date().equals(move.from()) ? source : day(move.date());
        var anchor = source.stream().filter(t -> t.getId() == move.id()).findFirst().orElseThrow(this::stale);
        if (anchor.getBoardId() != null) throw stale();
        if (!Objects.equals(anchor.getUpcomingGroup(), move.group())) throw stale();
        var moving = source.stream().filter(t -> t == anchor || (move.whole()
            && move.group().equals(t.getUpcomingGroup()) && !t.isComplete())).toList();
        if (move.whole() && (anchor.isComplete() || move.members() == null ||
                !new HashSet<>(move.members()).equals(new HashSet<>(moving.stream().map(TodoItem::getId).toList())))) throw stale();
        source.removeAll(moving);
        int index = target.size();
        if (move.reorder() && (source != target || move.group() == null || move.join() != null)) throw stale();
        String group = move.whole() || move.reorder() ? move.group() : null;
        if (move.whole() && source != target) group = UUID.randomUUID().toString();
        if (move.join() != null) {
            var other = target.stream().filter(t -> t.getId().equals(move.join())).findFirst().orElseThrow(this::stale);
            if (other.isComplete() || anchor.isComplete()) throw stale();
            group = other.getUpcomingGroup();
            if (group == null) {
                group = UUID.randomUUID().toString();
                other.setUpcomingGroup(group);
                if (other.getPushedFromId() != null) other.setMovedInUpcoming(true);
            }
            index = target.indexOf(other) + 1;
        } else if (move.before() != null) {
            var next = target.stream().filter(t -> t.getId().equals(move.before())).findFirst().orElseThrow(this::stale);
            index = target.indexOf(next);
        }
        for (var item : moving) {
            if (item.getPushedFromId() != null) item.setMovedInUpcoming(true);
            events.publishEvent(new Moved(item.getId(), move.from(), move.date()));
            item.setTaskDate(move.date());
            item.setUpcomingGroup(group);
        }
        target.addAll(index, moving);
        if (source != target) order(source);
        order(target);
    }
}
