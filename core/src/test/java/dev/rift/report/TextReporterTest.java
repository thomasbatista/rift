package dev.rift.report;

import dev.rift.model.Finding;
import dev.rift.model.Rule;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class TextReporterTest {

    private static final Finding MISSING = new Finding(Rule.MISSING_ENDPOINT, "GET", "/a", "f.ts", 1, 1.0, "explains a");
    private static final Finding FIELD = new Finding(Rule.MISSING_FIELD, "GET", "/b", "f.ts", 2, 0.8, "explains b");
    private static final Finding ORPHAN = new Finding(Rule.ORPHAN_ENDPOINT, "GET", "/c", null, 0, 0.8, "explains c");

    @Test
    void sectionsComeEndpointsThenFieldsThenOrphans() {
        String text = render(false, MISSING, FIELD, ORPHAN);

        assertTrue(text.contains("MISSING_ENDPOINT (1)"));
        assertTrue(text.contains("MISSING_FIELD (1)"));
        assertTrue(text.contains("ORPHAN_ENDPOINT (1)"));
        assertTrue(text.indexOf("MISSING_ENDPOINT") < text.indexOf("MISSING_FIELD"));
        assertTrue(text.indexOf("MISSING_FIELD") < text.indexOf("ORPHAN_ENDPOINT"));
        assertTrue(text.contains("1 missing, 1 missing field, 1 orphan."));
    }

    @Test
    void messagesExplainMissingThingsButNotOrphans() {
        String text = render(false, MISSING, FIELD, ORPHAN);

        assertTrue(text.contains("      explains a"));
        assertTrue(text.contains("      explains b"));
        assertFalse(text.contains("      explains c"));
    }

    @Test
    void aMissingFieldIsRed() {
        assertTrue(render(true, FIELD).contains("\u001B[31mMISSING_FIELD (1)"));
    }

    private static String render(boolean color, Finding... findings) {
        Report report = new Report("spec.json", new Coverage(6, 5, 5 / 6.0), 0.8, 0, List.of(findings));
        return new TextReporter(color).render(report);
    }
}