package dev.rift.engine;

import dev.rift.model.ConsumedCall;
import dev.rift.model.ConsumptionGraph;
import dev.rift.model.Endpoint;
import dev.rift.model.Finding;
import dev.rift.model.ResponseShape;
import dev.rift.model.Rule;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/**
 * Compares what the backend declares with what the frontend calls and reads.
 *
 * <p>Every finding carries a confidence and none is hidden here: deciding how much doubt is
 * acceptable is up to whoever shows the report.
 */
public final class DiffEngine {

    private static final int MAX_FIELDS_SHOWN = 10;

    private static final Comparator<Finding> ORDER = Comparator
            .comparing(Finding::rule)
            .thenComparing(finding -> finding.file() == null ? "" : finding.file())
            .thenComparingInt(Finding::line)
            .thenComparing(Finding::path)
            .thenComparing(Finding::method)
            .thenComparing(Finding::message);

    private DiffEngine() {
    }

    public static List<Finding> analyze(List<Endpoint> endpoints, ConsumptionGraph graph) {
        List<Finding> findings = new ArrayList<>();
        Set<Endpoint> used = new HashSet<>();

        List<ConsumedCall> resolvedCalls = graph.calls().stream().filter(ConsumedCall::isResolved).toList();
        for (ConsumedCall call : resolvedCalls) {
            List<Endpoint> sameMethod = endpoints.stream()
                    .filter(endpoint -> endpoint.method().equals(call.method()))
                    .toList();

            List<Endpoint> matches = PathMatcher.bestMatches(call.url(), sameMethod);
            if (matches.isEmpty()) {
                findings.add(missing(call, endpoints));
            } else {
                used.addAll(matches);
                findings.addAll(missingFields(call, matches));
            }
        }

        // The less of the frontend we understood, the likelier an "unused" endpoint is used by
        // a call we could not read.
        double understood = graph.calls().isEmpty() ? 0.0 : (double) resolvedCalls.size() / graph.calls().size();
        for (Endpoint endpoint : endpoints) {
            if (!used.contains(endpoint)) {
                findings.add(orphan(endpoint, understood));
            }
        }

        findings.sort(ORDER);
        return findings;
    }

    private static Finding missing(ConsumedCall call, List<Endpoint> endpoints) {
        // Only a strict match is "the same path": a loose one is a different endpoint that merely
        // could accept this URL, so claiming it exists "for other methods" would be misleading.
        List<String> otherMethods = PathMatcher.bestMatches(call.url(), endpoints).stream()
                .filter(endpoint -> PathMatcher.match(call.url(), endpoint.pathTemplate())
                        .map(PathMatcher.Match::strict)
                        .orElse(false))
                .map(Endpoint::method)
                .distinct()
                .sorted()
                .toList();

        String message = otherMethods.isEmpty()
                ? "The backend does not declare " + call.method() + " " + call.url()
                : "The backend declares " + call.url() + " only for " + String.join(", ", otherMethods)
                + ", not for " + call.method();

        return new Finding(Rule.MISSING_ENDPOINT, call.method(), call.url(),
                call.file(), call.line(), call.confidence(), message);
    }

    /**
     * Fields the code reads from the response that the spec does not declare. Judged only when the
     * call is surely this one endpoint and the spec describes its response; a list read as an object
     * (or the other way round) is a different kind of problem and is left alone.
     */
    private static List<Finding> missingFields(ConsumedCall call, List<Endpoint> matches) {
        if (call.fieldsRead().isEmpty() || matches.size() != 1) {
            return List.of();
        }

        Endpoint endpoint = matches.get(0);
        boolean sameEndpoint = PathMatcher.match(call.url(), endpoint.pathTemplate())
                .map(PathMatcher.Match::strict)
                .orElse(false);
        ResponseShape shape = endpoint.response();
        if (!sameEndpoint || !shape.known()) {
            return List.of();
        }

        List<Finding> findings = new ArrayList<>();
        for (String field : call.fieldsRead()) {
            boolean isItemField = field.startsWith("[].");
            if (shape.declares(field) || isItemField != shape.isList()) {
                continue;
            }
            findings.add(missingField(call, endpoint, field, isItemField));
        }
        return findings;
    }

    private static Finding missingField(ConsumedCall call, Endpoint endpoint, String field, boolean isItemField) {
        String name = isItemField ? field.substring(3) : field;
        List<String> declared = endpoint.response().fields().stream()
                .map(declaredField -> isItemField ? declaredField.substring(3) : declaredField)
                .sorted()
                .toList();

        StringBuilder message = new StringBuilder(call.method()).append(' ').append(endpoint.pathTemplate());
        if (isItemField) {
            message.append(" returns a list whose items have no field \"").append(name).append("\". They have: ");
        } else {
            message.append(" returns no field \"").append(name).append("\". It returns: ");
        }
        message.append(listOf(declared)).append('.');
        Suggestions.closest(name, declared)
                .ifPresent(suggestion -> message.append(" Did you mean \"").append(suggestion).append("\"?"));

        return new Finding(Rule.MISSING_FIELD, call.method(), endpoint.pathTemplate(),
                call.file(), call.line(), call.confidence(), message.toString());
    }

    private static String listOf(List<String> names) {
        if (names.size() <= MAX_FIELDS_SHOWN) {
            return String.join(", ", names);
        }
        return String.join(", ", names.subList(0, MAX_FIELDS_SHOWN))
                + ", ... (+" + (names.size() - MAX_FIELDS_SHOWN) + " more)";
    }

    private static Finding orphan(Endpoint endpoint, double confidence) {
        return new Finding(Rule.ORPHAN_ENDPOINT, endpoint.method(), endpoint.pathTemplate(),
                null, 0, confidence,
                "No call in the scanned frontend code reaches " + endpoint.method() + " " + endpoint.pathTemplate());
    }
}