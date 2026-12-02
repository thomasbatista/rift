package dev.rift.report;

import dev.rift.model.Finding;
import dev.rift.model.Rule;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;

class ReportTest {

    private static final Coverage COVERAGE = new Coverage(6, 5, 5 / 6.0);
    private static final Finding MISSING = new Finding(Rule.MISSING_ENDPOINT, "GET", "/a", "f.ts", 1, 1.0, "m");
    private static final Finding FIELD = new Finding(Rule.MISSING_FIELD, "GET", "/b", "f.ts", 2, 0.8, "m");
    private static final Finding ORPHAN = new Finding(Rule.ORPHAN_ENDPOINT, "GET", "/c", null, 0, 0.8, "m");

    @Test
    void aCleanReportSaysThereIsNoDrift() {
        assertEquals("No drift found.", report().counts());
    }

    @Test
    void theWordingIsUnchangedWhenThereAreNoMissingFields() {
        assertEquals("1 missing, 1 orphan.", report(MISSING, ORPHAN).counts());
    }

    @Test
    void aMissingFieldGetsItsOwnCount() {
        assertEquals("1 missing, 1 missing field, 1 orphan.", report(MISSING, FIELD, ORPHAN).counts());
    }

    @Test
    void severalMissingFieldsArePlural() {
        assertEquals("0 missing, 2 missing fields, 0 orphan.", report(FIELD, FIELD).counts());
    }

    private static Report report(Finding... findings) {
        return new Report("spec.json", COVERAGE, 0.8, 0, List.of(findings));
    }
}