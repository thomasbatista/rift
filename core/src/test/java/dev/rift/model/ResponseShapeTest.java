package dev.rift.model;

import org.junit.jupiter.api.Test;

import java.util.Set;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class ResponseShapeTest {

    @Test
    void aListHasOnlyItemFields() {
        assertTrue(new ResponseShape(true, Set.of("[].id", "[].name")).isList());
    }

    @Test
    void anObjectIsNotAList() {
        assertFalse(new ResponseShape(true, Set.of("id", "name")).isList());
    }

    @Test
    void anUnknownShapeIsNeitherKnownNorAList() {
        assertFalse(ResponseShape.UNKNOWN.known());
        assertFalse(ResponseShape.UNKNOWN.isList());
    }

    @Test
    void declaresTellsWhichFieldsExist() {
        ResponseShape shape = new ResponseShape(true, Set.of("id"));

        assertTrue(shape.declares("id"));
        assertFalse(shape.declares("name"));
    }

    @Test
    void anEndpointWithoutAShapeHasAnUnknownOne() {
        assertEquals(new Endpoint("GET", "/x", ResponseShape.UNKNOWN), new Endpoint("get", "/x"));
    }
}