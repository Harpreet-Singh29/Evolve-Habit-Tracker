package com.harpreetsingh29.habittracker.widget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.net.Uri
import android.os.Bundle
import android.util.TypedValue
import android.widget.RemoteViews
import com.harpreetsingh29.habittracker.MainActivity
import com.harpreetsingh29.habittracker.R
import org.json.JSONObject

/**
 * Home-screen widget redesigned in place: aggregate today progress ring plus a
 * separate restrictions-to-atone chip.
 *
 * Reads the latest payload written by the WebView via saveWidgetData(). Valid
 * payloads are retained as the last-valid snapshot; if a later payload is
 * missing or malformed, that snapshot stays visible while the existing
 * refresh mechanism runs. With no valid snapshot ever received, the widget
 * shows a neutral unavailable state — never preview/sample values.
 */
class AdjutantWidgetProvider : AppWidgetProvider() {

    override fun onUpdate(context: Context, appWidgetManager: AppWidgetManager, appWidgetIds: IntArray) {
        if (appWidgetIds.isEmpty()) return
        val prefs = context.getSharedPreferences(WIDGET_PREFS, Context.MODE_PRIVATE)
        val state = loadDisplayState(prefs)
        val frameRes = WidgetRingFrames.resourceFor(progressOf(state))
        for (appWidgetId in appWidgetIds) {
            updateWidget(context, appWidgetManager, appWidgetId, state, frameRes)
        }
    }

    override fun onAppWidgetOptionsChanged(
        context: Context,
        appWidgetManager: AppWidgetManager,
        appWidgetId: Int,
        newOptions: Bundle,
    ) {
        val prefs = context.getSharedPreferences(WIDGET_PREFS, Context.MODE_PRIVATE)
        val state = loadDisplayState(prefs)
        updateWidget(context, appWidgetManager, appWidgetId, state, WidgetRingFrames.resourceFor(progressOf(state)))
    }

    private fun progressOf(state: WidgetDisplayState): Float =
        (state as? WidgetDisplayState.Valid)?.data?.progress ?: 0f

    private fun loadDisplayState(prefs: SharedPreferences): WidgetDisplayState {
        val currentJson = prefs.getString(WIDGET_DATA_KEY, null)
        val current = parseWidgetData(currentJson)
        if (current != null) {
            if (currentJson != null) {
                prefs.edit().putString(LAST_VALID_DATA_KEY, currentJson).apply()
            }
            return WidgetDisplayState.Valid(current)
        }
        val lastValid = parseWidgetData(prefs.getString(LAST_VALID_DATA_KEY, null))
        // Legacy fallback: pre-v2 web payloads (e.g. the live production app
        // while it lags the APK) carry only undone/outstanding counts. Derive
        // display data from them instead of freezing on the last snapshot.
        // The derived value is deliberately not stored as the last-valid
        // snapshot, which remains a genuine v2 payload.
        val legacy = parseLegacyWidgetData(currentJson)
        if (legacy != null) {
            val derived = WidgetDataNormalizer.fromLegacy(
                undone = legacy.first,
                outstanding = legacy.second,
                lastValidTotal = lastValid?.totalHabits,
            )
            if (derived != null) return WidgetDisplayState.Valid(derived)
        }
        return WidgetDataNormalizer.resolve(current = null, lastValid = lastValid)
    }

    private fun parseLegacyWidgetData(json: String?): Pair<Long, Long>? {
        if (json.isNullOrBlank()) return null
        return try {
            val obj = JSONObject(json)
            val undone = integralField(obj, FIELD_LEGACY_UNDONE) ?: return null
            val outstanding = integralField(obj, FIELD_LEGACY_OUTSTANDING) ?: return null
            undone to outstanding
        } catch (_: Exception) {
            null
        }
    }

    private fun parseWidgetData(json: String?): NormalizedWidgetData? {
        if (json.isNullOrBlank()) return null
        return try {
            val obj = JSONObject(json)
            val completed = integralField(obj, FIELD_COMPLETED) ?: return null
            val total = integralField(obj, FIELD_TOTAL) ?: return null
            val restrictions = integralField(obj, FIELD_RESTRICTIONS)
                ?: integralField(obj, FIELD_RESTRICTIONS_ALIAS)
                ?: return null
            WidgetDataNormalizer.normalize(completed, total, restrictions)
        } catch (_: Exception) {
            null
        }
    }

    private fun integralField(obj: JSONObject, name: String): Long? {
        if (!obj.has(name) || obj.isNull(name)) return null
        val value = obj.opt(name) as? Number ?: return null
        val asDouble = value.toDouble()
        if (!asDouble.isFinite() || asDouble % 1.0 != 0.0) return null
        if (asDouble < Long.MIN_VALUE.toDouble() || asDouble > Long.MAX_VALUE.toDouble()) return null
        return asDouble.toLong()
    }

    private fun updateWidget(
        context: Context,
        appWidgetManager: AppWidgetManager,
        appWidgetId: Int,
        state: WidgetDisplayState,
        ringFrameRes: Int,
    ) {
        val views = RemoteViews(context.packageName, R.layout.widget_adjutant)
        val remainingForSize = (state as? WidgetDisplayState.Valid)?.data?.remainingHabits
        val textSizes = textSizesFor(remainingForSize)

        views.setTextViewTextSize(R.id.widget_heading, TypedValue.COMPLEX_UNIT_SP, textSizes.headingSp)
        views.setTextViewTextSize(R.id.widget_remaining_count, TypedValue.COMPLEX_UNIT_SP, textSizes.countSp)
        views.setTextViewTextSize(R.id.widget_remaining_label, TypedValue.COMPLEX_UNIT_SP, textSizes.labelSp)
        views.setTextViewTextSize(R.id.widget_atone_chip, TypedValue.COMPLEX_UNIT_SP, textSizes.chipSp)

        views.setImageViewResource(R.id.widget_ring_image, ringFrameRes)

        when (state) {
            is WidgetDisplayState.Valid -> {
                val data = state.data
                views.setTextViewText(R.id.widget_remaining_count, data.remainingHabits.toString())
                views.setTextViewText(R.id.widget_remaining_label, context.getString(R.string.widget_left_label))
                views.setTextViewText(
                    R.id.widget_atone_chip,
                    context.getString(R.string.widget_atone_format, data.restrictionsToAton),
                )
                views.setContentDescription(
                    R.id.widget_ring_container,
                    context.getString(
                        R.string.widget_ring_accessibility_format,
                        data.completedHabits,
                        data.totalHabits,
                        data.remainingHabits,
                    ),
                )
                views.setContentDescription(
                    R.id.widget_atone_chip,
                    context.getString(R.string.widget_chip_accessibility_format, data.restrictionsToAton),
                )
            }
            WidgetDisplayState.Unavailable -> {
                views.setTextViewText(R.id.widget_remaining_count, context.getString(R.string.widget_unavailable_count))
                views.setTextViewText(R.id.widget_remaining_label, context.getString(R.string.widget_left_label))
                views.setTextViewText(R.id.widget_atone_chip, context.getString(R.string.widget_unavailable_atone))
                views.setContentDescription(
                    R.id.widget_ring_container,
                    context.getString(R.string.widget_unavailable_accessibility),
                )
                views.setContentDescription(
                    R.id.widget_atone_chip,
                    context.getString(R.string.widget_chip_unavailable_accessibility),
                )
            }
        }

        views.setOnClickPendingIntent(
            R.id.widget_ring_container,
            pendingIntent(context, TODAY_URL, REQUEST_TODAY),
        )
        views.setOnClickPendingIntent(
            R.id.widget_atone_chip,
            pendingIntent(context, ATONE_URL, REQUEST_ATONE),
        )

        appWidgetManager.updateAppWidget(appWidgetId, views)
    }

    private data class WidgetTextSizes(
        val headingSp: Float,
        val countSp: Float,
        val labelSp: Float,
        val chipSp: Float,
    )

    // Fixed 2x2 widget: use the largest readable sizes, stepping the count
    // down only when its digit count would otherwise overflow the ring.
    private fun textSizesFor(remainingHabits: Int?): WidgetTextSizes {
        val countSp = when {
            remainingHabits != null && remainingHabits >= 1000 -> 30f
            remainingHabits != null && remainingHabits >= 100 -> 36f
            else -> 42f
        }
        return WidgetTextSizes(headingSp = 11f, countSp = countSp, labelSp = 13f, chipSp = 12f)
    }

    private fun pendingIntent(context: Context, url: String, requestCode: Int): PendingIntent {
        val intent = Intent(context, MainActivity::class.java).apply {
            action = Intent.ACTION_VIEW
            data = Uri.parse(url)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        return PendingIntent.getActivity(
            context,
            requestCode,
            intent,
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
    }

    private companion object {
        const val WIDGET_PREFS = "evolve_widget"
        const val WIDGET_DATA_KEY = "widget_data"
        const val LAST_VALID_DATA_KEY = "widget_data_last_valid"
        const val FIELD_COMPLETED = "completedHabits"
        const val FIELD_TOTAL = "totalHabits"
        const val FIELD_RESTRICTIONS = "restrictionsToAton"
        const val FIELD_RESTRICTIONS_ALIAS = "restrictionsToAtone"
        const val FIELD_LEGACY_UNDONE = "undoneCount"
        const val FIELD_LEGACY_OUTSTANDING = "outstandingCount"
        const val TODAY_URL = "https://evolve-habit-tracker-two.vercel.app/?tab=today"
        const val ATONE_URL = "https://evolve-habit-tracker-two.vercel.app/?tab=stats&adjutant=1"
        const val REQUEST_TODAY = 1001
        const val REQUEST_ATONE = 1002
    }
}
