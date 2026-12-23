package org.codeforphilly.bdt.library.api;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;

class ModelRegistryPathTest {

    @Test
    void convertsBackslashesToForwardSlashes() {
        assertEquals("checks/age/x.dmn", ModelRegistry.toResourcePath("checks\\age\\x.dmn"));
    }

    @Test
    void preservesForwardSlashes() {
        assertEquals("checks/age/x.dmn", ModelRegistry.toResourcePath("checks/age/x.dmn"));
    }

    @Test
    void normalizesMixedSeparators() {
        assertEquals("checks/age/x.dmn", ModelRegistry.toResourcePath("checks\\age/x.dmn"));
    }
}
