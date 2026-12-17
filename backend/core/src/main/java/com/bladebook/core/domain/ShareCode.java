package com.bladebook.core.domain;

import java.text.Normalizer;
import java.util.Locale;
import java.util.Optional;
import java.util.random.RandomGenerator;

/**
 * A skater's share code (ADR-MASTER section 3, "Share code"; ADR-026 d4): the first 3 letters of the skater's first
 * name (uppercased, accents dropped, anything but A–Z skipped, filled from the last name when the first is shorter),
 * a dash, then 5 random characters from the coach code's set: {@code MIA-4K7QX}. Typed ignoring case and the dash.
 * Issued once, when the skater is created, and never changed.
 *
 * <p>A name with fewer than 3 letters A–Z in all is padded with {@code X} so every code has the same shape (not in the
 * ADR; settled in Batch 11).
 */
public final class ShareCode {

    public static final int RANDOM_LENGTH = 5;

    private ShareCode() {
    }

    /** A new code for a skater with this full name. Pass a {@link java.security.SecureRandom} outside tests. */
    public static String generate(String fullName, RandomGenerator random) {
        StringBuilder sb = new StringBuilder(prefix(fullName)).append('-');
        for (int position = 0; position < RANDOM_LENGTH; position++) {
            sb.append(CoachCode.ALPHABET.charAt(random.nextInt(CoachCode.ALPHABET.length())));
        }
        return sb.toString();
    }

    /** The three letters a code starts with. */
    static String prefix(String fullName) {
        String plain = Normalizer.normalize(fullName == null ? "" : fullName, Normalizer.Form.NFD)
                .replaceAll("\\p{M}", "").toUpperCase(Locale.ROOT).replaceAll("[^A-Z]", "");
        StringBuilder sb = new StringBuilder(plain.length() > 3 ? plain.substring(0, 3) : plain);
        while (sb.length() < 3) {
            sb.append('X');
        }
        return sb.toString();
    }

    /** A code as typed, in its stored form ({@code MIA-4K7QX}), or empty when it can't be a share code. */
    public static Optional<String> normalise(String typed) {
        if (typed == null) {
            return Optional.empty();
        }
        String compact = typed.replaceAll("[\\s-]", "").toUpperCase(Locale.ROOT);
        if (compact.length() != 3 + RANDOM_LENGTH) {
            return Optional.empty();
        }
        for (int position = 0; position < 3; position++) {
            if (compact.charAt(position) < 'A' || compact.charAt(position) > 'Z') {
                return Optional.empty();
            }
        }
        for (int position = 3; position < compact.length(); position++) {
            if (CoachCode.ALPHABET.indexOf(compact.charAt(position)) < 0) {
                return Optional.empty();
            }
        }
        return Optional.of(compact.substring(0, 3) + "-" + compact.substring(3));
    }
}
