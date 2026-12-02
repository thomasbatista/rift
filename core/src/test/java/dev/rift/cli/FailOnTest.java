package dev.rift.cli;

import dev.rift.model.Finding;
import dev.rift.model.Rule;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class FailOnTest {

    private static final Finding MISSING = new Finding(Rule.MISSING_ENDPOINT, "GET", "/a", "f.ts", 1, 1.0, "m");
    private static final Finding FIELD = new Finding(Rule.MISSING_FIELD, "GET", "/b", "f.ts", 2, 0.8, "m");
    private static final Finding ORPHAN = new Finding(Rule.ORPHAN_ENDPOINT, "GET", "/c", null, 0, 0.8, "m");

    @Test
    void missingFailsForEndpointsAndFieldsButNotForOrphans() {
        assertTrue(FailOn.MISSING.fails(MISSING));
        assertTrue(FailOn.MISSING.fails(FIELD));
        assertFalse(FailOn.MISSING.fails(ORPHAN));
    }

    @Test
    void allAndNeverBehaveAsTheirNamesSay() {
        assertTrue(FailOn.ALL.fails(ORPHAN));
        assertFalse(FailOn.NEVER.fails(FIELD));
    }
}