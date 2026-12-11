package com.harpreetsingh29.habittracker.widget

import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.content.SharedPreferences
import android.widget.RemoteViews
import com.harpreetsingh29.habittracker.R

/**
 * Home-screen widget showing undone count and outstanding Adjutant restriction count.
 * Reads data from SharedPreferences written by the WebView via saveWidgetData().
 */
class AdjutantWidgetProvider : AppWidgetProvider() {

    private val WIDGET_PREFS = "evolve_widget"
    private val WIDGET_DATA_KEY = "widget_data"

    override fun onUpdate(context: Context, appWidgetManager: AppWidgetManager, appWidgetIds: IntArray) {
        for (appWidgetId in appWidgetIds) {
            updateWidget(context, appWidgetManager, appWidgetId)
        }
    }

    override fun onReceive(context: Context, intent: android.content.Intent) {
        super.onReceive(context, intent)
        if (intent.action == AppWidgetManager.ACTION_APPWIDGET_UPDATE) {
            val appWidgetIds = intent.getIntArrayExtra(AppWidgetManager.EXTRA_APPWIDGET_IDS)
            if (appWidgetIds != null) {
                onUpdate(context, AppWidgetManager.getInstance(context), appWidgetIds)
            }
        }
    }

    private fun updateWidget(context: Context, appWidgetManager: AppWidgetManager, appWidgetId: Int) {
        val prefs = context.getSharedPreferences(WIDGET_PREFS, Context.MODE_PRIVATE)
        val json = prefs.getString(WIDGET_DATA_KEY, null)
        
        var undoneCount = 0
        var outstandingCount = 0
        var privilegeCount = 0
        
        if (json != null) {
            try {
                val jsonObject = org.json.JSONObject(json)
                undoneCount = jsonObject.optInt("undoneCount", 0)
                outstandingCount = jsonObject.optInt("outstandingCount", 0)
                privilegeCount = jsonObject.optInt("privilegeCount", 0)
            } catch (e: Exception) {
                // Ignore parse errors, use defaults
            }
        }

        val views = RemoteViews(context.packageName, R.layout.widget_adjutant)
        
        // Set undone count
        views.setTextViewText(R.id.widget_undone_count, undoneCount.toString())
        views.setTextViewText(R.id.widget_undone_label, context.getString(R.string.widget_undone_label))
        
        // Set outstanding Adjutant restriction count
        views.setTextViewText(R.id.widget_adjutant_count, outstandingCount.toString())
        views.setTextViewText(R.id.widget_adjutant_label, context.getString(R.string.widget_adjutant_label))
        
        // Set privilege count
        views.setTextViewText(R.id.widget_privilege_count, "$privilegeCount/2")
        views.setTextViewText(R.id.widget_privilege_label, context.getString(R.string.widget_privilege_label))
        
        // Click opens app to Stats tab
        val pendingIntent = android.content.Intent(context, com.harpreetsingh29.habittracker.MainActivity::class.java).apply {
            action = android.content.Intent.ACTION_VIEW
            data = android.net.Uri.parse("https://evolve-habit-tracker-two.vercel.app/?tab=stats")
            addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK)
        }.let { android.app.PendingIntent.getActivity(context, 0, it, android.app.PendingIntent.FLAG_IMMUTABLE) }
        
        views.setOnClickPendingIntent(R.id.widget_root, pendingIntent)
        
        appWidgetManager.updateAppWidget(appWidgetId, views)
    }
}