package com.kbzhu.family;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

@CapacitorPlugin(name = "BackupFiles")
public class BackupFilesPlugin extends Plugin {
    @PluginMethod
    public void save(PluginCall call) {
        Intent picker = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        picker.addCategory(Intent.CATEGORY_OPENABLE);
        picker.setType(call.getString("mimeType", "application/octet-stream"));
        picker.putExtra(Intent.EXTRA_TITLE, call.getString("name", "КБЖУ.json"));
        startActivityForResult(call, picker, "writeDocument");
    }

    @ActivityCallback
    private void writeDocument(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Intent data = result.getData();
        Uri file = data == null ? null : data.getData();
        JSObject response = new JSObject();
        if (result.getResultCode() != Activity.RESULT_OK || file == null) {
            response.put("saved", false);
            call.resolve(response);
            return;
        }

        try (OutputStream stream = getContext().getContentResolver().openOutputStream(file, "wt")) {
            if (stream == null) throw new IOException("Не удалось открыть выбранный файл");
            stream.write(call.getString("content", "").getBytes(StandardCharsets.UTF_8));
        } catch (IOException | SecurityException error) {
            call.reject("Не удалось сохранить файл", error);
            return;
        }
        response.put("saved", true);
        call.resolve(response);
    }
}
