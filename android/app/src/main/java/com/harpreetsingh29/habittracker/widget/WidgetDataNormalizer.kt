package com.harpreetsingh29.habittracker.widget

data class NormalizedWidgetData(
    val completedHabits: Int,
    val totalHabits: Int,
    val remainingHabits: Int,
    val restrictionsToAton: Int,
    val progress: Float,
)

sealed interface WidgetDisplayState {
    object Unavailable : WidgetDisplayState
    data class Valid(val data: NormalizedWidgetData) : WidgetDisplayState
}

object WidgetDataNormalizer {
    fun normalize(completed: Long?, total: Long?, restrictions: Long?): NormalizedWidgetData? {
        val validCompleted = completed?.takeIf(::isValidCount) ?: return null
        val validTotal = total?.takeIf(::isValidCount) ?: return null
        val validRestrictions = restrictions?.takeIf(::isValidCount) ?: return null

        val clampedCompleted = minOf(validCompleted, validTotal)
        val progress = if (validTotal == 0L) {
            0f
        } else {
            clampedCompleted.toFloat() / validTotal.toFloat()
        }

        return NormalizedWidgetData(
            completedHabits = clampedCompleted.toInt(),
            totalHabits = validTotal.toInt(),
            remainingHabits = (validTotal - clampedCompleted).toInt(),
            restrictionsToAton = validRestrictions.toInt(),
            progress = progress.coerceIn(0f, 1f),
        )
    }

    /**
     * Derives display data from a legacy payload (undone/outstanding counts
     * only, sent by web builds predating the v2 fields). Completed is unknown
     * from legacy data, so anchor on the last valid snapshot's total (the
     * usual case is completions changing during a day while the item set
     * stays fixed): total = max(lastValidTotal, undone) and
     * completed = total - undone. This is exact while the item set is
     * unchanged and approximate only across web/APK version skew.
     */
    fun fromLegacy(undone: Long?, outstanding: Long?, lastValidTotal: Int?): NormalizedWidgetData? {
        val validUndone = undone?.takeIf(::isValidCount) ?: return null
        val validOutstanding = outstanding?.takeIf(::isValidCount) ?: return null
        val total = maxOf((lastValidTotal ?: 0).toLong(), validUndone)
        if (total > Int.MAX_VALUE.toLong()) return null
        val completed = total - validUndone
        val progress = if (total == 0L) 0f else completed.toFloat() / total.toFloat()
        return NormalizedWidgetData(
            completedHabits = completed.toInt(),
            totalHabits = total.toInt(),
            remainingHabits = validUndone.toInt(),
            restrictionsToAton = validOutstanding.toInt(),
            progress = progress.coerceIn(0f, 1f),
        )
    }

    /** Maps a 0..1 progress fraction to a semicircle frame index (0..100). */
    fun frameIndex(progress: Float): Int {
        if (progress.isNaN()) return 0
        return Math.round(progress.coerceIn(0f, 1f) * 100f)
    }

    fun resolve(current: NormalizedWidgetData?, lastValid: NormalizedWidgetData?): WidgetDisplayState =
        when {
            current != null -> WidgetDisplayState.Valid(current)
            lastValid != null -> WidgetDisplayState.Valid(lastValid)
            else -> WidgetDisplayState.Unavailable
        }

    private fun isValidCount(value: Long): Boolean =
        value in 0..Int.MAX_VALUE.toLong()
}
