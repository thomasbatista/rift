package dev.rift.model;

import java.util.Objects;

/**
 * An operation exposed by the backend, as declared in its API spec.
 *
 * @param method       HTTP method, always uppercase (GET, POST...)
 * @param pathTemplate full path with parameters as {name}, e.g. /api/v2/boards/{boardID}
 * @param response     the fields its success response declares
 */
public record Endpoint(String method, String pathTemplate, ResponseShape response) {

    public Endpoint {
        Objects.requireNonNull(method, "method");
        Objects.requireNonNull(pathTemplate, "pathTemplate");
        Objects.requireNonNull(response, "response");
        method = method.toUpperCase();
    }

    /** An endpoint whose response is not described. */
    public Endpoint(String method, String pathTemplate) {
        this(method, pathTemplate, ResponseShape.UNKNOWN);
    }
}