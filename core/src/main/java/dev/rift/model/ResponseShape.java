package dev.rift.model;

import java.util.Set;

/**
 * The fields an endpoint's success response declares.
 *
 * <p>A field of the body is written {@code name}; a field of the items of a list body is written
 * {@code [].name}. Only the first level is described.
 *
 * @param known  false when the spec says too little to judge (no properties, an open object, text...)
 * @param fields the declared fields; empty when not known
 */
public record ResponseShape(boolean known, Set<String> fields) {

    /** The spec does not describe the response well enough to tell which fields exist. */
    public static final ResponseShape UNKNOWN = new ResponseShape(false, Set.of());

    public ResponseShape {
        fields = Set.copyOf(fields);
    }

    public boolean declares(String field) {
        return fields.contains(field);
    }

    /** True when the body is a list: every declared field belongs to its items. */
    public boolean isList() {
        return !fields.isEmpty() && fields.stream().allMatch(field -> field.startsWith("[]."));
    }
}