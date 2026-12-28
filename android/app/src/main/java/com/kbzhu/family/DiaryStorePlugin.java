package com.kbzhu.family;

import android.content.ContentValues;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteException;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "DiaryStore")
public class DiaryStorePlugin extends Plugin {
    // Limit chunk size so a long diary also fits Android's CursorWindow.
    private static final int CHUNK_SIZE = 128 * 1024;
    private SQLiteDatabase database;

    private SQLiteDatabase store() {
        if (database == null) {
            database = getContext().openOrCreateDatabase("diary.db", 0, null);
            database.execSQL("CREATE TABLE IF NOT EXISTS snapshots (" +
                "account TEXT, part INTEGER, content TEXT, PRIMARY KEY (account, part))");
        }
        return database;
    }

    @PluginMethod
    public void read(PluginCall call) {
        String[] account = {call.getString("key")};
        try (Cursor rows = store().rawQuery(
                "SELECT content FROM snapshots WHERE account = ? ORDER BY part", account)) {
            StringBuilder contents = new StringBuilder();
            while (rows.moveToNext()) contents.append(rows.getString(0));
            JSObject response = new JSObject();
            if (contents.length() > 0) response.put("value", contents.toString());
            call.resolve(response);
        } catch (SQLiteException error) {
            call.reject("Не удалось прочитать дневник", error);
        }
    }

    @PluginMethod
    public void write(PluginCall call) {
        String account = call.getString("key");
        String value = call.getString("value");
        if (account == null || value == null || value.isEmpty()) {
            call.reject("Пустая запись");
            return;
        }
        try {
            SQLiteDatabase db = store();
            db.beginTransaction();
            try {
                db.delete("snapshots", "account = ?", new String[]{account});
                ContentValues row = new ContentValues();
                row.put("account", account);
                int start = 0;
                while (start < value.length()) {
                    int end = Math.min(start + CHUNK_SIZE, value.length());
                    if (end < value.length() && Character.isHighSurrogate(value.charAt(end - 1))) end--;
                    row.put("part", start);
                    row.put("content", value.substring(start, end));
                    db.insertOrThrow("snapshots", null, row);
                    start = end;
                }
                db.setTransactionSuccessful();
            } finally {
                db.endTransaction();
            }
            call.resolve();
        } catch (SQLiteException error) {
            call.reject("Не удалось записать дневник", error);
        }
    }

    @Override
    protected void handleOnDestroy() {
        if (database != null) database.close();
    }
}
