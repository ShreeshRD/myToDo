package com.myapp.todo;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;

import java.time.LocalDateTime;
import java.util.Optional;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

@Service
public class ScratchpadService {

    @Autowired
    private ScratchpadRepository repository;

    // Using specific ID 1 for the singleton scratchpad for now
    private static final Long DEFAULT_ID = 1L;

    public Scratchpad getLastScratchpad() {
        Optional<Scratchpad> scratchpad = repository.findById(DEFAULT_ID);
        return scratchpad.orElseGet(() -> {
            Scratchpad newScratchpad = new Scratchpad("");
            newScratchpad.setId(DEFAULT_ID);
            return repository.save(newScratchpad);
        });
    }

    // Keep the legacy row intact as a recovery copy, including unknown block fields.
    private static final long PAGES = 2L;
    private final ObjectMapper json = new ObjectMapper();

    public synchronized Scratchpad pages() {
        protectLegacyRow();
        return repository.findById(PAGES).orElseGet(() -> {
            String raw = getLastScratchpad().getContent();
            try {
                var blocks = json.readTree(raw == null || raw.isBlank() ? "[]" : raw);
                if (!blocks.isArray()) throw new IllegalArgumentException();
                var pages = json.createArrayNode();
                pages.addObject().put("id", "old").put("title", "old")
                    .putNull("parent").set("blocks", blocks);
                Scratchpad result = new Scratchpad(pages.toString());
                result.setId(PAGES);
                return repository.save(result);
            } catch (java.io.IOException | IllegalArgumentException ex) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "Unreadable legacy Scratchpad", ex);
            }
        });
    }

    private boolean protectedLegacy;

    private void protectLegacyRow() {
        if (protectedLegacy) return;
        jdbc.execute((org.springframework.jdbc.core.ConnectionCallback<Void>) connection -> {
            if (connection.getMetaData().getDatabaseProductName().equalsIgnoreCase("SQLite")) {
                try (var statement = connection.createStatement()) {
                    statement.execute("""
                        CREATE TRIGGER IF NOT EXISTS scratchpad_legacy_readonly BEFORE UPDATE ON scratchpad
                        WHEN OLD.id = 1 AND EXISTS (SELECT 1 FROM scratchpad WHERE id = 2)
                        BEGIN SELECT RAISE(ABORT, 'Paged scratchpad exists. Reconcile before rollback.'); END
                        """);
                }
            }
            return null;
        });
        protectedLegacy = true;
    }

    public synchronized Scratchpad savePages(String previous, String content) throws java.io.IOException {
        Scratchpad current = pages();
        if (!current.getContent().equals(previous)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Scratchpad changed in another session");
        }
        var next = json.readTree(content);
        var ids = new java.util.HashSet<String>();
        if (!next.isArray()) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        for (var page : next) {
            if (!page.path("blocks").isArray() || !page.path("title").isTextual()
                    || !page.path("id").isTextual() || !ids.add(page.get("id").asText())) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
            }
        }
        for (var page : json.readTree(previous)) {
            if (!ids.contains(page.get("id").asText())) throw new ResponseStatusException(HttpStatus.CONFLICT);
        }
        current.setContent(content);
        current.setLastModified(LocalDateTime.now());
        return repository.save(current);
    }

    @Autowired private jakarta.persistence.EntityManagerFactory factory;
    @Autowired private org.springframework.jdbc.core.JdbcTemplate jdbc;

    // Hibernate's SQLite sequence allocator needs its own writer connection.
    // Reserve IDs before taking a read lock. Unused IDs are safe gaps on rollback.
    private record Keys(long task, long event) {}
    private long nextId(org.hibernate.engine.spi.SharedSessionContractImplementor session, Object entity) {
        var generator = session.getEntityPersister(null, entity).getGenerator();
        return ((Number) ((org.hibernate.generator.BeforeExecutionGenerator) generator)
            .generate(session, entity, null, org.hibernate.generator.EventType.INSERT)).longValue();
    }

    @Autowired private org.springframework.transaction.support.TransactionTemplate transactions;

    public record Approval(String id, String category, java.time.LocalDate date, boolean task) {}

    public synchronized Scratchpad approve(String previous, java.util.List<Approval> choices) {
        if (!pages().getContent().equals(previous)) throw new ResponseStatusException(HttpStatus.CONFLICT);
        var keys = new java.util.ArrayDeque<Keys>();
        try (var em = factory.createEntityManager()) {
            var session = em.unwrap(org.hibernate.engine.spi.SharedSessionContractImplementor.class);
            for (var choice : choices) if (choice.task())
                keys.add(new Keys(nextId(session, new TodoItem()), nextId(session, new TaskEvent())));
        }
        return transactions.execute(status -> {
            try {
                if (!pages().getContent().equals(previous))
                    throw new ResponseStatusException(HttpStatus.CONFLICT);
                var list = (com.fasterxml.jackson.databind.node.ArrayNode) json.readTree(previous);
                var source = list.findParents("blocks").stream()
                    .filter(p -> "ideas".equals(p.path("id").asText())).findFirst().orElseThrow();
                var blocks = (com.fasterxml.jackson.databind.node.ArrayNode) source.get("blocks");
                for (var choice : choices) {
                    String category = choice.category();
                    if (category == null || category.isBlank() || (!choice.task() && category.length() > 200))
                        throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
                    int index = 0;
                    while (index < blocks.size() && !blocks.get(index).path("id").asText().equals(choice.id())) index++;
                    if (index == blocks.size()) throw new ResponseStatusException(HttpStatus.CONFLICT);
                    var idea = blocks.remove(index);
                    if (choice.task()) {
                        StringBuilder note = new StringBuilder();
                        describe(idea, note, "");
                        if (choice.date() == null || note.toString().isBlank())
                            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
                        String name = idea.path("content").asText().strip().lines().findFirst().orElse("Idea");
                        var ids = keys.remove();
                        String date = choice.date().toString();
                        var now = java.sql.Timestamp.valueOf(LocalDateTime.now());
                        jdbc.update("""
                            INSERT INTO todo_item (id, category, name, description, task_date, created_at,
                              complete, in_progress, long_term, priority, repeat_type, repeat_duration, uuid, updated_at, synced_at, day_order)
                            SELECT ?, ?, ?, ?, ?, ?, false, false, false, 0, ?, 0, ?, ?, ?, COALESCE(MAX(day_order), 0)+1
                            FROM todo_item WHERE task_date = ?
                            """, ids.task(), category, name, note.toString().stripTrailing(), date, now,
                            TodoItem.RepeatPattern.NONE.ordinal(), java.util.UUID.randomUUID().toString(),
                            now.getTime(), now.getTime(), date);
                        jdbc.update("""
                            INSERT INTO task_event (id, task_id, created_at, type, detail)
                            VALUES (?, ?, ?, 'CREATED', 'Created from Idea Dump')
                            """, ids.event(), ids.task(), now);
                    } else {
                        com.fasterxml.jackson.databind.node.ArrayNode target = null;
                        for (var page : list) {
                            if ("ideas".equals(page.path("parent").asText())
                                    && category.equalsIgnoreCase(page.path("title").asText())) {
                                target = (com.fasterxml.jackson.databind.node.ArrayNode) page.get("blocks");
                                break;
                            }
                        }
                        if (target == null) target = list.addObject()
                            .put("id", java.util.UUID.randomUUID().toString()).put("parent", "ideas")
                            .put("title", category).putArray("blocks");
                        target.add(idea);
                    }
                }
                if (blocks.isEmpty()) blocks.addObject().put("id", java.util.UUID.randomUUID().toString())
                    .put("type", "p").put("content", "").putArray("children");
                return savePages(previous, list.toString());
            } catch (java.io.IOException ex) {
                throw new IllegalArgumentException(ex);
            }
        });
    }

    private void describe(com.fasterxml.jackson.databind.JsonNode block, StringBuilder text, String indent) {
        text.append(indent);
        if ("todo".equals(block.path("type").asText())) text.append(block.path("checked").asBoolean() ? "[x] " : "[ ] ");
        text.append(block.path("content").asText()).append(System.lineSeparator());
        for (var child : block.path("children")) describe(child, text, indent + "  ");
    }
}
