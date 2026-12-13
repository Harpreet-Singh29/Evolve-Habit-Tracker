package com.harpreetsingh29.habittracker.widget

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class WidgetDataNormalizerTest {

    @Test
    fun normalizesValidCountsAndSeparatesRestrictions() {
        val data = WidgetDataNormalizer.normalize(completed = 5, total = 8, restrictions = 2)

        assertEquals(5, data?.completedHabits)
        assertEquals(8, data?.totalHabits)
        assertEquals(3, data?.remainingHabits)
        assertEquals(2, data?.restrictionsToAton)
        assertEquals(0.625f, data?.progress ?: -1f, 0.0001f)
    }

    @Test
    fun validZeroTotalDoesNotDivideByZero() {
        val data = WidgetDataNormalizer.normalize(completed = 0, total = 0, restrictions = 0)

        assertEquals(0, data?.completedHabits)
        assertEquals(0, data?.remainingHabits)
        assertEquals(0f, data?.progress ?: -1f, 0.0001f)
    }

    @Test
    fun clampsCompletedToTotal() {
        val data = WidgetDataNormalizer.normalize(completed = 10, total = 8, restrictions = 7)

        assertEquals(8, data?.completedHabits)
        assertEquals(0, data?.remainingHabits)
        assertEquals(1f, data?.progress ?: -1f, 0.0001f)
        assertEquals(7, data?.restrictionsToAton)
    }

    @Test
    fun completedWithZeroTotalClampsToZero() {
        val data = WidgetDataNormalizer.normalize(completed = 3, total = 0, restrictions = 1)

        assertEquals(0, data?.completedHabits)
        assertEquals(0, data?.remainingHabits)
        assertEquals(0f, data?.progress ?: -1f, 0.0001f)
        assertEquals(1, data?.restrictionsToAton)
    }

    @Test
    fun missingValuesAreUnavailable() {
        assertNull(WidgetDataNormalizer.normalize(completed = null, total = 8, restrictions = 2))
        assertNull(WidgetDataNormalizer.normalize(completed = 5, total = null, restrictions = 2))
        assertNull(WidgetDataNormalizer.normalize(completed = 5, total = 8, restrictions = null))
    }

    @Test
    fun negativeValuesAreUnavailable() {
        assertNull(WidgetDataNormalizer.normalize(completed = -1, total = 8, restrictions = 2))
        assertNull(WidgetDataNormalizer.normalize(completed = 5, total = -8, restrictions = 2))
        assertNull(WidgetDataNormalizer.normalize(completed = 5, total = 8, restrictions = -2))
    }

    @Test
    fun extremeValuesAreUnavailable() {
        assertNull(
            WidgetDataNormalizer.normalize(
                completed = Int.MAX_VALUE.toLong() + 1,
                total = 8,
                restrictions = 2,
            ),
        )
        assertNull(
            WidgetDataNormalizer.normalize(
                completed = 5,
                total = 8,
                restrictions = Int.MAX_VALUE.toLong() + 1,
            ),
        )
    }

    @Test
    fun staleValidSnapshotIsKeptWhenCurrentDataIsInvalid() {
        val stale = WidgetDataNormalizer.normalize(completed = 5, total = 8, restrictions = 2)
        val state = WidgetDataNormalizer.resolve(current = null, lastValid = stale)

        assertTrue(state is WidgetDisplayState.Valid)
        assertEquals(3, (state as WidgetDisplayState.Valid).data.remainingHabits)
    }

    @Test
    fun currentValidSnapshotWinsOverStaleSnapshot() {
        val stale = WidgetDataNormalizer.normalize(completed = 5, total = 8, restrictions = 2)
        val current = WidgetDataNormalizer.normalize(completed = 8, total = 8, restrictions = 0)
        val state = WidgetDataNormalizer.resolve(current = current, lastValid = stale)

        assertEquals(current, (state as WidgetDisplayState.Valid).data)
    }

    @Test
    fun legacyFallbackDerivesCompletedFromLastValidTotal() {
        val data = WidgetDataNormalizer.fromLegacy(undone = 2, outstanding = 3, lastValidTotal = 8)

        assertEquals(6, data?.completedHabits)
        assertEquals(8, data?.totalHabits)
        assertEquals(2, data?.remainingHabits)
        assertEquals(3, data?.restrictionsToAton)
        assertEquals(0.75f, data?.progress ?: -1f, 0.0001f)
    }

    @Test
    fun legacyFallbackTracksCompletionsWhenTotalUnchanged() {
        // Snapshot of a 2-item day; legacy undone drops 2 -> 1 -> 0 as items
        // are completed, so derived progress must move 0% -> 50% -> 100%.
        assertEquals(0f, WidgetDataNormalizer.fromLegacy(2, 0, 2)?.progress ?: -1f, 0.0001f)
        assertEquals(0.5f, WidgetDataNormalizer.fromLegacy(1, 0, 2)?.progress ?: -1f, 0.0001f)
        assertEquals(1f, WidgetDataNormalizer.fromLegacy(0, 0, 2)?.progress ?: -1f, 0.0001f)
    }

    @Test
    fun legacyFallbackGrowsTotalWhenUndoneExceedsSnapshot() {
        val data = WidgetDataNormalizer.fromLegacy(undone = 2, outstanding = 0, lastValidTotal = 1)

        assertEquals(0, data?.completedHabits)
        assertEquals(2, data?.totalHabits)
        assertEquals(0f, data?.progress ?: -1f, 0.0001f)
    }

    @Test
    fun legacyFallbackWithoutLastValidAssumesZeroCompleted() {
        val data = WidgetDataNormalizer.fromLegacy(undone = 2, outstanding = 0, lastValidTotal = null)

        assertEquals(0, data?.completedHabits)
        assertEquals(2, data?.totalHabits)
        assertEquals(2, data?.remainingHabits)
        assertEquals(0f, data?.progress ?: -1f, 0.0001f)
    }

    @Test
    fun legacyFallbackValidZeroCounts() {
        val data = WidgetDataNormalizer.fromLegacy(undone = 0, outstanding = 0, lastValidTotal = 0)

        assertEquals(0, data?.totalHabits)
        assertEquals(0, data?.remainingHabits)
        assertEquals(0f, data?.progress ?: -1f, 0.0001f)
    }

    @Test
    fun legacyFallbackRejectsInvalidCounts() {
        assertNull(WidgetDataNormalizer.fromLegacy(undone = null, outstanding = 0, lastValidTotal = 0))
        assertNull(WidgetDataNormalizer.fromLegacy(undone = 1, outstanding = null, lastValidTotal = 0))
        assertNull(WidgetDataNormalizer.fromLegacy(undone = -1, outstanding = 0, lastValidTotal = 0))
        assertNull(WidgetDataNormalizer.fromLegacy(undone = 1, outstanding = -2, lastValidTotal = 0))
        assertNull(
            WidgetDataNormalizer.fromLegacy(
                undone = Int.MAX_VALUE.toLong() + 1,
                outstanding = 0,
                lastValidTotal = 0,
            ),
        )
    }

    @Test
    fun frameIndexMapsProgressToPercent() {
        assertEquals(0, WidgetDataNormalizer.frameIndex(0f))
        assertEquals(50, WidgetDataNormalizer.frameIndex(0.5f))
        assertEquals(63, WidgetDataNormalizer.frameIndex(0.625f))
        assertEquals(100, WidgetDataNormalizer.frameIndex(1f))
    }

    @Test
    fun frameIndexClampsOutOfRangeProgress() {
        assertEquals(0, WidgetDataNormalizer.frameIndex(-0.25f))
        assertEquals(100, WidgetDataNormalizer.frameIndex(1.25f))
        assertEquals(0, WidgetDataNormalizer.frameIndex(Float.NaN))
    }

    @Test
    fun noCurrentOrStaleDataIsUnavailable() {
        val state = WidgetDataNormalizer.resolve(current = null, lastValid = null)

        assertTrue(state is WidgetDisplayState.Unavailable)
    }
}
