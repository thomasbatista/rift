package dev.rift.loader;

import dev.rift.model.Endpoint;
import dev.rift.model.ResponseShape;
import io.swagger.parser.OpenAPIParser;
import io.swagger.v3.oas.models.OpenAPI;
import io.swagger.v3.oas.models.Operation;
import io.swagger.v3.oas.models.PathItem;
import io.swagger.v3.oas.models.media.ArraySchema;
import io.swagger.v3.oas.models.media.ComposedSchema;
import io.swagger.v3.oas.models.media.MediaType;
import io.swagger.v3.oas.models.media.Schema;
import io.swagger.v3.oas.models.responses.ApiResponse;
import io.swagger.v3.oas.models.responses.ApiResponses;
import io.swagger.v3.parser.core.models.ParseOptions;
import io.swagger.v3.parser.core.models.SwaggerParseResult;

import java.net.URI;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;

/**
 * Reads an API spec (Swagger 2.0 or OpenAPI 3, JSON or YAML) and lists the
 * operations it declares, with the fields their success responses declare.
 */
public final class OpenApiLoader {

    private static final int MAX_SCHEMA_DEPTH = 8;

    private OpenApiLoader() {
    }

    public static List<Endpoint> load(String location) {
        ParseOptions options = new ParseOptions();
        options.setResolve(true);

        SwaggerParseResult result = new OpenAPIParser().readLocation(location, null, options);
        OpenAPI api = result.getOpenAPI();
        if (api == null) {
            throw new IllegalArgumentException(
                    "Could not read spec at " + location + ": " + result.getMessages());
        }

        List<Endpoint> endpoints = new ArrayList<>();
        if (api.getPaths() == null) {
            return endpoints;
        }

        String basePath = basePathOf(api);
        for (Map.Entry<String, PathItem> entry : api.getPaths().entrySet()) {
            String fullPath = withBasePath(basePath, entry.getKey());
            for (Map.Entry<PathItem.HttpMethod, Operation> operation : entry.getValue().readOperationsMap().entrySet()) {
                endpoints.add(new Endpoint(operation.getKey().name(), fullPath, shapeOf(operation.getValue(), api)));
            }
        }

        endpoints.sort(Comparator.comparing(Endpoint::pathTemplate).thenComparing(Endpoint::method));
        return endpoints;
    }

    /** Swagger 2.0 "basePath" is converted by the parser into the first server URL. */
    private static String basePathOf(OpenAPI api) {
        if (api.getServers() == null || api.getServers().isEmpty()) {
            return "";
        }
        String url = api.getServers().get(0).getUrl();
        if (url == null) {
            return "";
        }
        try {
            String path = URI.create(url).getPath();
            return path == null ? "" : path.replaceAll("/+$", "");
        } catch (IllegalArgumentException e) {
            return "";
        }
    }

    /** Adds the base path unless the spec path already starts with it (Focalboard has one such case). */
    private static String withBasePath(String basePath, String path) {
        if (basePath.isEmpty() || path.equals(basePath) || path.startsWith(basePath + "/")) {
            return path;
        }
        return basePath + path;
    }

    // ---- response fields --------------------------------------------------------------------

    /** The fields of the first success (2xx) response, or UNKNOWN when the spec does not say enough. */
    private static ResponseShape shapeOf(Operation operation, OpenAPI api) {
        ApiResponses responses = operation.getResponses();
        if (responses == null) {
            return ResponseShape.UNKNOWN;
        }

        String success = responses.keySet().stream()
                .filter(code -> code.startsWith("2"))
                .sorted()
                .findFirst()
                .orElse(null);
        if (success == null) {
            return ResponseShape.UNKNOWN;
        }

        ApiResponse response = resolveResponse(responses.get(success), api);
        if (response == null || response.getContent() == null || response.getContent().isEmpty()) {
            return ResponseShape.UNKNOWN;
        }

        Set<String> fields = new TreeSet<>();
        for (MediaType mediaType : response.getContent().values()) {
            if (!collectFields(mediaType.getSchema(), "", fields, api, 0)) {
                return ResponseShape.UNKNOWN;
            }
        }
        return new ResponseShape(true, fields);
    }

    /** Adds the fields of the schema to {@code fields}; false when the schema says too little to judge. */
    private static boolean collectFields(Schema<?> schema, String prefix, Set<String> fields, OpenAPI api, int depth) {
        Schema<?> resolved = resolveSchema(schema, api);
        if (resolved == null || depth > MAX_SCHEMA_DEPTH) {
            return false;
        }

        if (resolved instanceof ComposedSchema composed) {
            return collectComposed(composed, prefix, fields, api, depth);
        }
        if (resolved instanceof ArraySchema array) {
            // Lists inside lists are not followed.
            return prefix.isEmpty() && collectFields(array.getItems(), "[].", fields, api, depth + 1);
        }
        return collectObject(resolved, prefix, fields);
    }

    private static boolean collectObject(Schema<?> schema, String prefix, Set<String> fields) {
        Map<String, Schema> properties = schema.getProperties();
        if (properties == null || properties.isEmpty()) {
            return false;
        }

        // An object that allows additional properties may carry any field, so it proves nothing.
        Object additional = schema.getAdditionalProperties();
        if (additional != null && !Boolean.FALSE.equals(additional)) {
            return false;
        }

        for (String name : properties.keySet()) {
            fields.add(prefix + name);
        }
        return true;
    }

    /** allOf, anyOf and oneOf: a field is declared when any part declares it. */
    private static boolean collectComposed(ComposedSchema schema, String prefix, Set<String> fields, OpenAPI api, int depth) {
        boolean any = false;
        if (schema.getProperties() != null && !schema.getProperties().isEmpty()) {
            if (!collectObject(schema, prefix, fields)) {
                return false;
            }
            any = true;
        }

        for (List<Schema> group : Arrays.asList(schema.getAllOf(), schema.getAnyOf(), schema.getOneOf())) {
            if (group == null) {
                continue;
            }
            for (Schema<?> member : group) {
                if (!collectFields(member, prefix, fields, api, depth + 1)) {
                    return false;
                }
                any = true;
            }
        }
        return any;
    }

    /** Follows "$ref": "#/components/schemas/Name" to the schema it points at. */
    private static Schema<?> resolveSchema(Schema<?> schema, OpenAPI api) {
        Schema<?> current = schema;
        for (int hops = 0; current != null && current.get$ref() != null; hops++) {
            if (hops > 5 || api.getComponents() == null || api.getComponents().getSchemas() == null) {
                return null;
            }
            current = api.getComponents().getSchemas().get(nameOf(current.get$ref()));
        }
        return current;
    }

    /** Follows "$ref": "#/components/responses/Name" to the response it points at. */
    private static ApiResponse resolveResponse(ApiResponse response, OpenAPI api) {
        ApiResponse current = response;
        for (int hops = 0; current != null && current.get$ref() != null; hops++) {
            if (hops > 5 || api.getComponents() == null || api.getComponents().getResponses() == null) {
                return null;
            }
            current = api.getComponents().getResponses().get(nameOf(current.get$ref()));
        }
        return current;
    }

    private static String nameOf(String ref) {
        return ref.substring(ref.lastIndexOf('/') + 1);
    }
}