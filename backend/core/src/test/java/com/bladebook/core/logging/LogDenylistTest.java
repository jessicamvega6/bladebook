package com.bladebook.core.logging;

import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * The "never log" denylist (Open-Pending section 9; ADR-MASTER section 19; Batch 32b, ruling 5): every log call in the
 * backend's main code is read, and the build fails if one names a denylisted field, as a name, a getter or a string.
 */
class LogDenylistTest {

    /** The backend's modules, from core's folder (where Maven runs core's tests). */
    private static final List<Path> SOURCES = List.of("core", "api-coach", "api-client", "consumers").stream()
            .map(module -> Path.of("..", module, "src", "main", "java")).toList();

    /** A call that writes an application log line; the access log names fields, never values, and isn't one. */
    private static final Pattern LOG_CALL = Pattern.compile(
            "\\b(?:LOG|LOGGER|log|getLogger\\(\\))\\s*\\.\\s*(?:trace|debug|fine|info|config|warn|warning|error|severe|log)\\s*\\(");

    record Call(Path file, int line, String text) {
    }

    /** A {@code throw new ...(...)}: BladeBook's own errors keep their message in the logs, so it's read like a log call. */
    private static final Pattern THROW = Pattern.compile("\\bthrow\\s+new\\s+[\\w.]+\\s*\\(");

    /**
     * Calls that copy another error's message, each re-throwing a message BladeBook itself wrote. Any other
     * {@code getMessage()} in a log call or a throw fails the test: a library's message can hold personal data.
     */
    private static final List<String> OWN_MESSAGE_PASSED_ON = List.of(
            "EmailNotAccepted.java", // the first EmailNotAccepted's message, "email not accepted: <template>"
            "RegistrationRules.java"); // a DomainException's message, written by core.domain

    /** Each log call's whole argument list, from its opening parenthesis to the one that closes it. */
    static List<Call> logCalls(Path file, String source) {
        return calls(LOG_CALL, file, source);
    }

    /** Each {@code throw new ...(...)}, likewise. */
    static List<Call> throwCalls(Path file, String source) {
        return calls(THROW, file, source);
    }

    private static List<Call> calls(Pattern start, Path file, String source) {
        List<Call> out = new ArrayList<>();
        Matcher matcher = start.matcher(source);
        while (matcher.find()) {
            int depth = 1;
            int index = matcher.end();
            while (index < source.length() && depth > 0) {
                char character = source.charAt(index++);
                if (character == '(') {
                    depth++;
                } else if (character == ')') {
                    depth--;
                }
            }
            int line = (int) source.substring(0, matcher.start()).chars().filter(character -> character == '\n').count() + 1;
            out.add(new Call(file, line, source.substring(matcher.start(), index)));
        }
        return out;
    }

    /** The denylisted names a call mentions: as a word, a getter ({@code getClientEmail}) or inside a string. */
    static List<String> named(String call) {
        List<String> out = new ArrayList<>();
        for (String field : LogDenylist.FIELDS) {
            String getter = "get" + Character.toUpperCase(field.charAt(0)) + field.substring(1);
            if (Pattern.compile("\\b(" + Pattern.quote(field) + "|" + Pattern.quote(getter) + ")\\b").matcher(call).find()) {
                out.add(field);
            }
        }
        for (String field : LogDenylist.READ_ONLY_MATCH) {
            String getter = "get" + Character.toUpperCase(field.charAt(0)) + field.substring(1);
            if (Pattern.compile("\\." + field + "\\s*\\(\\s*\\)|\\b" + getter + "\\b|\"" + field + "\"").matcher(call).find()) {
                out.add(field);
            }
        }
        return out;
    }

    private static List<Call> everyLogCall() {
        return every(LogDenylistTest::logCalls);
    }

    private static List<Call> everyThrow() {
        return every(LogDenylistTest::throwCalls);
    }

    private static List<Call> every(java.util.function.BiFunction<Path, String, List<Call>> find) {
        List<Call> calls = new ArrayList<>();
        for (Path root : SOURCES) {
            try (Stream<Path> files = Files.walk(root)) {
                for (Path file : files.filter(path -> path.toString().endsWith(".java")).toList()) {
                    calls.addAll(find.apply(file, Files.readString(file)));
                }
            } catch (IOException error) {
                throw new UncheckedIOException(error);
            }
        }
        return calls;
    }

    @Test
    void noLogCallInTheBackendNamesADenylistedField() {
        List<Call> calls = everyLogCall();
        assertThat(calls).as("log calls found (the scan works)").hasSizeGreaterThan(20);
        List<String> offenders = calls.stream().filter(call -> !named(call.text()).isEmpty())
                .map(call -> call.file() + ":" + call.line() + " names " + named(call.text())).toList();
        assertThat(offenders).as("log calls naming a denylisted field").isEmpty();
    }

    @Test
    void noThrowInTheBackendNamesADenylistedField() {
        List<Call> throwsFound = everyThrow();
        assertThat(throwsFound).as("throws found (the scan works)").hasSizeGreaterThan(40);
        List<String> offenders = throwsFound.stream().filter(call -> !named(call.text()).isEmpty())
                .map(call -> call.file() + ":" + call.line() + " names " + named(call.text())).toList();
        assertThat(offenders).as("throws naming a denylisted field").isEmpty();
    }

    @Test
    void noLogCallOrThrowPassesOnAnotherErrorsMessage() {
        List<Call> all = new ArrayList<>(everyLogCall());
        all.addAll(everyThrow());
        List<String> offenders = all.stream().filter(call -> call.text().contains("getMessage()"))
                .filter(call -> !OWN_MESSAGE_PASSED_ON.contains(call.file().getFileName().toString()))
                .map(call -> call.file() + ":" + call.line()).toList();
        assertThat(offenders).as("a log call or throw passing on another error's message").isEmpty();
    }

    @Test
    void theScanCatchesANameAGetterAndAString() {
        assertThat(named("LOG.info(\"sent to {}\", r.clientEmail())")).containsExactly("clientEmail");
        assertThat(named("LOG.warn(\"x\", p.getStudentName())")).containsExactly("studentName");
        assertThat(named("LOG.info(\"paymentInstructions changed\")")).containsExactly("paymentInstructions");
        assertThat(named("LOG.info(\"email (local outbox): \" + email.template())")).isEmpty();
        assertThat(named("LOG.info(\"{} skaters\", studentNameCount)")).isEmpty(); // a longer word isn't the field
        // email and phone: only a read of the value, not the word
        assertThat(named("LOG.log(Level.WARNING, \"email not accepted: \" + email.template(), e)")).isEmpty();
        assertThat(named("LOG.info(\"to {}\", coach.email())")).containsExactly("email");
        assertThat(named("LOG.info(\"to {}\", e.data().get(\"phone\"))")).containsExactly("phone");
        assertThat(named("LOG.info(\"to {}\", user.getEmail())")).containsExactly("email");
    }

    @Test
    void theScanReadsACallToItsClosingParenthesis() {
        List<Call> calls = logCalls(Path.of("X.java"), "a();\n  LOG.log(Level.WARNING, f(x, \"y\"), e);\nb();");
        assertThat(calls).hasSize(1);
        assertThat(calls.get(0).line()).isEqualTo(2);
        assertThat(calls.get(0).text()).isEqualTo("LOG.log(Level.WARNING, f(x, \"y\"), e)");
        assertThat(logCalls(Path.of("X.java"), "context.getLogger().log(o.metric());")).hasSize(1);
    }

    @Test
    void theDenylistCoversContactDetailsNamesCodesAndPaymentHandles() {
        assertThat(LogDenylist.FIELDS).contains("clientEmail", "loginEmail", "businessEmail", "clientPhone", "phoneLast4",
                "studentName", "clientName", "firstName", "lastName", "fullName", "memberName", "coachCode", "shareCode",
                "skaterCode", "paymentInstructions", "venmoHandle", "paypalHandle", "cashappHandle", "registrationNumber");
    }
}
