package dev.rift.engine;

import java.util.Collection;
import java.util.Locale;
import java.util.Optional;

/** Finds the declared name a mistyped or renamed one most likely meant. */
final class Suggestions {

    private Suggestions() {
    }

    /**
     * The candidate closest to {@code wanted}: a few edits away, or one that contains the other
     * (owner and ownerName). Case is ignored. When several are equally close, the first alphabetically.
     */
    static Optional<String> closest(String wanted, Collection<String> candidates) {
        String target = wanted.toLowerCase(Locale.ROOT);
        String best = null;
        int bestDistance = Integer.MAX_VALUE;

        for (String candidate : candidates.stream().sorted().toList()) {
            String other = candidate.toLowerCase(Locale.ROOT);
            int distance = distance(target, other);
            boolean contains = target.length() >= 3 && other.length() >= 3
                    && (other.contains(target) || target.contains(other));
            boolean closeEnough = distance <= Math.max(2, target.length() / 3);

            if ((contains || closeEnough) && distance < bestDistance) {
                best = candidate;
                bestDistance = distance;
            }
        }
        return Optional.ofNullable(best);
    }

    /** Number of single character edits (insert, delete, replace) to turn one text into the other. */
    static int distance(String a, String b) {
        int[] previous = new int[b.length() + 1];
        int[] current = new int[b.length() + 1];
        for (int j = 0; j <= b.length(); j++) {
            previous[j] = j;
        }

        for (int i = 1; i <= a.length(); i++) {
            current[0] = i;
            for (int j = 1; j <= b.length(); j++) {
                int replace = previous[j - 1] + (a.charAt(i - 1) == b.charAt(j - 1) ? 0 : 1);
                current[j] = Math.min(replace, Math.min(previous[j] + 1, current[j - 1] + 1));
            }
            int[] swap = previous;
            previous = current;
            current = swap;
        }
        return previous[b.length()];
    }
}