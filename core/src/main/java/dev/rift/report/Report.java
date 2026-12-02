package dev.rift.report;

import dev.rift.model.Finding;
import dev.rift.model.Rule;

import java.util.List;

/**
 * Everything a reporter needs to show.
 *
 * @param spec           where the backend spec was read from
 * @param coverage       how much of the frontend was understood
 * @param minConfidence  findings below this confidence are not in {@code findings}
 * @param hiddenFindings how many findings were left out because of {@code minConfidence}
 * @param findings       the findings to show
 */
public record Report(String spec, Coverage coverage, double minConfidence, int hiddenFindings, List<Finding> findings) {

    public Report {
        findings = List.copyOf(findings);
    }

    /** One sentence with the number of findings of each kind, or "No drift found." */
    public String counts() {
        long missing = count(Rule.MISSING_ENDPOINT);
        long fields = count(Rule.MISSING_FIELD);
        long orphans = count(Rule.ORPHAN_ENDPOINT);

        if (missing + fields + orphans == 0) {
            return "No drift found.";
        }

        StringBuilder sentence = new StringBuilder().append(missing).append(" missing");
        if (fields > 0) {
            sentence.append(", ").append(fields).append(" missing field").append(fields == 1 ? "" : "s");
        }
        return sentence.append(", ").append(orphans).append(" orphan.").toString();
    }

    private long count(Rule rule) {
        return findings.stream().filter(finding -> finding.rule() == rule).count();
    }
}