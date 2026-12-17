package com.bladebook.core.domain;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import java.nio.file.Files;
import java.nio.file.Path;
import java.time.DayOfWeek;
import java.time.LocalTime;
import java.util.ArrayList;
import java.util.EnumSet;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Reads {@code schedule-cases.json} at the repository root: the cases the Java and TypeScript schedule
 * logic must both pass (ADR-013 decision 3b). The web's tests read the same file.
 */
final class ScheduleCases {

    private static final JsonNode ROOT = load();

    private ScheduleCases() {
    }

    static JsonNode section(String name) {
        JsonNode cases = ROOT.get(name);
        if (cases == null || !cases.isArray() || cases.isEmpty()) {
            throw new IllegalStateException("schedule-cases.json has no cases under " + name);
        }
        return cases;
    }

    private static JsonNode load() {
        Path dir = Path.of("").toAbsolutePath();
        while (dir != null) {
            Path file = dir.resolve("schedule-cases.json");
            if (Files.exists(file)) {
                return JsonMapper.builder().build().readTree(file.toFile());
            }
            dir = dir.getParent();
        }
        throw new IllegalStateException("schedule-cases.json not found above " + Path.of("").toAbsolutePath());
    }

    // ------------------------------------------------------------- conversions

    static DayOfWeek day(int index) {
        return index == 0 ? DayOfWeek.SUNDAY : DayOfWeek.of(index);
    }

    static LocalTime time(JsonNode node) {
        return node == null || node.isNull() ? null : LocalTime.parse(node.asString());
    }

    static Integer integer(JsonNode node) {
        return node == null || node.isNull() ? null : node.asInt();
    }

    /** A template as the fixture writes it; a left-out field takes the default its "_about" names. */
    static BlockTemplate template(JsonNode template) {
        Set<DayOfWeek> days = EnumSet.noneOf(DayOfWeek.class);
        for (JsonNode dayIndex : template.get("days")) {
            days.add(day(dayIndex.asInt()));
        }
        Map<DayOfWeek, Set<LocalTime>> off = new HashMap<>();
        JsonNode offs = template.get("off");
        if (offs != null) {
            for (Map.Entry<String, JsonNode> entry : offs.properties()) {
                Set<LocalTime> times = new LinkedHashSet<>();
                for (JsonNode timeNode : entry.getValue()) {
                    times.add(LocalTime.parse(timeNode.asString()));
                }
                off.put(day(Integer.parseInt(entry.getKey())), times);
            }
        }
        return new BlockTemplate(
                template.get("seq").asInt(),
                template.has("name") ? template.get("name").asString() : "",
                time(template.get("startTime")),
                time(template.get("endTime")),
                integer(template.get("lessonMinutes")),
                template.has("priceMinor") ? integer(template.get("priceMinor")) : Integer.valueOf(5000),
                template.has("maxSkaters") ? integer(template.get("maxSkaters")) : Integer.valueOf(1),
                template.has("iceType")
                        ? (template.get("iceType").isNull() ? null : IceType.valueOf(template.get("iceType").asString()))
                        : IceType.PUBLIC,
                days, off);
    }

    static List<BlockTemplate> templates(JsonNode arr) {
        List<BlockTemplate> out = new ArrayList<>();
        for (JsonNode template : arr) {
            out.add(template(template));
        }
        return out;
    }

    static List<String> strings(JsonNode arr) {
        List<String> out = new ArrayList<>();
        for (JsonNode string : arr) {
            out.add(string.asString());
        }
        return out;
    }
}
