package dev.rift.engine;

import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;

class SuggestionsTest {

    @Test
    void suggestsANameThatContainsTheOtherOne() {
        assertEquals(Optional.of("ownerName"), Suggestions.closest("owner", List.of("id", "name", "ownerName")));
    }

    @Test
    void suggestsAFewEditsAway() {
        assertEquals(Optional.of("name"), Suggestions.closest("nmae", List.of("id", "name")));
    }

    @Test
    void suggestsNothingWhenNothingIsClose() {
        assertEquals(Optional.empty(), Suggestions.closest("title", List.of("id", "name")));
        assertEquals(Optional.empty(), Suggestions.closest("x", List.of()));
    }

    @Test
    void ignoresCase() {
        assertEquals(Optional.of("ownerName"), Suggestions.closest("OWNERNAME", List.of("id", "ownerName")));
    }

    @Test
    void prefersTheClosestAndThenTheFirstAlphabetically() {
        assertEquals(Optional.of("ownerName"), Suggestions.closest("ownerName", List.of("ownername", "ownerName")));
        assertEquals(Optional.of("aa"), Suggestions.closest("ab", List.of("ac", "aa")));
    }

    @Test
    void countsEdits() {
        assertEquals(3, Suggestions.distance("kitten", "sitting"));
        assertEquals(3, Suggestions.distance("", "abc"));
        assertEquals(0, Suggestions.distance("same", "same"));
    }
}