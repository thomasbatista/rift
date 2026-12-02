package dev.rift.loader;

import dev.rift.model.Endpoint;
import dev.rift.model.ResponseShape;
import org.junit.jupiter.api.Test;

import java.net.URL;
import java.nio.file.Path;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;

class OpenApiLoaderShapesTest {

    @Test
    void readsTheFieldsOfOpenApi3Responses() throws Exception {
        Map<String, ResponseShape> shapes = shapesOf("/specs/openapi3-schemas.json");

        assertEquals(Set.of("[].id", "[].name", "[].ownerName"), shapes.get("GET /projects").fields());
        assertEquals(Set.of("id", "name", "ownerName"), shapes.get("GET /projects/{id}").fields());
        assertEquals(Set.of("id", "name", "ownerName", "extra"), shapes.get("GET /combined").fields());
        assertFalse(shapes.get("GET /open").known(), "an open object may carry any field");
        assertFalse(shapes.get("GET /free").known(), "an object without properties says nothing");
        assertFalse(shapes.get("GET /text").known(), "text has no fields");
        assertFalse(shapes.get("GET /nothing").known(), "there is no success body");
    }

    @Test
    void readsTheFieldsOfSwagger2Responses() throws Exception {
        Map<String, ResponseShape> shapes = shapesOf("/specs/swagger2-schemas.yml");

        assertEquals(Set.of("[].id", "[].title"), shapes.get("GET /api/boards").fields());
        assertEquals(Set.of("id", "title"), shapes.get("GET /api/boards/{id}").fields());
    }

    private static Map<String, ResponseShape> shapesOf(String resource) throws Exception {
        return OpenApiLoader.load(resource(resource)).stream()
                .collect(Collectors.toMap(
                        endpoint -> endpoint.method() + " " + endpoint.pathTemplate(),
                        Endpoint::response));
    }

    private static String resource(String name) throws Exception {
        URL url = OpenApiLoaderShapesTest.class.getResource(name);
        if (url == null) {
            throw new IllegalStateException("missing test resource: " + name);
        }
        return Path.of(url.toURI()).toString();
    }
}