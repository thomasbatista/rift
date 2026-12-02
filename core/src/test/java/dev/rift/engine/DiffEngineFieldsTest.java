package dev.rift.engine;

import dev.rift.model.ConsumedCall;
import dev.rift.model.ConsumptionGraph;
import dev.rift.model.Endpoint;
import dev.rift.model.Finding;
import dev.rift.model.ResponseShape;
import dev.rift.model.Rule;
import dev.rift.model.UrlKind;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Set;
import java.util.stream.Collectors;
import java.util.stream.IntStream;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

class DiffEngineFieldsTest {

    private static final Endpoint PROJECT = new Endpoint("GET", "/api/projects/{id}", shape("id", "name", "ownerName"));
    private static final Endpoint LIST = new Endpoint("GET", "/api/projects", shape("[].id", "[].name"));
    private static final Endpoint OPAQUE = new Endpoint("GET", "/api/opaque/{id}", ResponseShape.UNKNOWN);
    private static final List<Endpoint> ENDPOINTS = List.of(PROJECT, LIST, OPAQUE);

    @Test
    void aFieldTheSpecDoesNotDeclareIsReported() {
        List<Finding> fields = missingFields(ENDPOINTS,
                call("GET", "/api/projects/{id}", UrlKind.TEMPLATE, "src/a.ts", 7, 0.8, "name", "owner"));

        assertEquals(1, fields.size());
        Finding finding = fields.get(0);
        assertEquals("GET /api/projects/{id} returns no field \"owner\". It returns: id, name, ownerName. "
                + "Did you mean \"ownerName\"?", finding.message());
        assertEquals("GET", finding.method());
        assertEquals("/api/projects/{id}", finding.path());
        assertEquals("src/a.ts", finding.file());
        assertEquals(7, finding.line());
        assertEquals(0.8, finding.confidence(), 1e-9);
    }

    @Test
    void declaredFieldsAreFine() {
        assertTrue(missingFields(ENDPOINTS,
                call("GET", "/api/projects/{id}", UrlKind.TEMPLATE, "a.ts", 1, 0.8, "id", "name")).isEmpty());
    }

    @Test
    void anUndescribedResponseIsNotJudged() {
        assertTrue(missingFields(ENDPOINTS,
                call("GET", "/api/opaque/{id}", UrlKind.TEMPLATE, "a.ts", 1, 0.8, "anything")).isEmpty());
    }

    @Test
    void theFieldsOfListItemsAreChecked() {
        List<Finding> fields = missingFields(ENDPOINTS,
                call("GET", "/api/projects", UrlKind.LITERAL, "a.ts", 1, 1.0, "[].name", "[].title"));

        assertEquals(1, fields.size());
        assertEquals("GET /api/projects returns a list whose items have no field \"title\". They have: id, name.",
                fields.get(0).message());
    }

    @Test
    void aListReadAsAnObjectAndTheOtherWayAroundAreLeftAlone() {
        assertTrue(missingFields(ENDPOINTS,
                call("GET", "/api/projects", UrlKind.LITERAL, "a.ts", 1, 1.0, "name")).isEmpty());
        assertTrue(missingFields(ENDPOINTS,
                call("GET", "/api/projects/{id}", UrlKind.TEMPLATE, "a.ts", 1, 0.8, "[].name")).isEmpty());
    }

    @Test
    void aLooseMatchIsNotJudged() {
        List<Endpoint> endpoints = List.of(new Endpoint("GET", "/api/boards/search", shape("a")));

        assertTrue(missingFields(endpoints,
                call("GET", "/api/boards/{id}", UrlKind.TEMPLATE, "a.ts", 1, 0.8, "x")).isEmpty());
    }

    @Test
    void fieldsOfACallToAMissingEndpointAreNotJudged() {
        List<Finding> findings = DiffEngine.analyze(ENDPOINTS, new ConsumptionGraph(1, "ts",
                List.of(call("GET", "/api/nothing", UrlKind.LITERAL, "a.ts", 1, 1.0, "a"))));

        assertEquals(0, only(findings, Rule.MISSING_FIELD).size());
        assertEquals(1, only(findings, Rule.MISSING_ENDPOINT).size());
    }

    @Test
    void ambiguousMatchesAreNotJudged() {
        List<Endpoint> endpoints = List.of(
                new Endpoint("GET", "/api/x/{a}", shape("p")),
                new Endpoint("GET", "/api/x/{b}", shape("q")));

        assertTrue(missingFields(endpoints, call("GET", "/api/x/1", UrlKind.LITERAL, "a.ts", 1, 1.0, "zzz")).isEmpty());
    }

    @Test
    void longFieldListsAreShortened() {
        Set<String> twelve = IntStream.rangeClosed(10, 21).mapToObj(i -> "f" + i).collect(Collectors.toSet());
        List<Endpoint> endpoints = List.of(new Endpoint("GET", "/api/big", new ResponseShape(true, twelve)));

        List<Finding> fields = missingFields(endpoints, call("GET", "/api/big", UrlKind.LITERAL, "a.ts", 1, 1.0, "nope"));

        assertTrue(fields.get(0).message().contains("f19, ... (+2 more)."));
    }

    @Test
    void eachMissingFieldIsReportedOnce() {
        assertEquals(2, missingFields(ENDPOINTS,
                call("GET", "/api/projects/{id}", UrlKind.TEMPLATE, "a.ts", 1, 0.8, "a", "b")).size());
    }

    @Test
    void findingsAreOrderedEndpointsThenFieldsThenOrphans() {
        List<Finding> findings = DiffEngine.analyze(ENDPOINTS, new ConsumptionGraph(1, "ts", List.of(
                call("GET", "/api/zzz", UrlKind.LITERAL, "b.ts", 4, 1.0),
                call("GET", "/api/projects/{id}", UrlKind.TEMPLATE, "a.ts", 9, 0.8, "owner"))));

        assertEquals(Rule.MISSING_ENDPOINT, findings.get(0).rule());
        assertEquals(Rule.MISSING_FIELD, findings.get(1).rule());
        assertEquals(Rule.ORPHAN_ENDPOINT, findings.get(findings.size() - 1).rule());
    }

    private static List<Finding> missingFields(List<Endpoint> endpoints, ConsumedCall... calls) {
        return only(DiffEngine.analyze(endpoints, new ConsumptionGraph(1, "ts", List.of(calls))), Rule.MISSING_FIELD);
    }

    private static List<Finding> only(List<Finding> findings, Rule rule) {
        return findings.stream().filter(finding -> finding.rule() == rule).toList();
    }

    private static ResponseShape shape(String... fields) {
        return new ResponseShape(true, Set.of(fields));
    }

    private static ConsumedCall call(String method, String url, UrlKind kind, String file, int line,
                                     double confidence, String... fieldsRead) {
        return new ConsumedCall(method, url, kind, file, line, confidence, List.of(fieldsRead));
    }
}