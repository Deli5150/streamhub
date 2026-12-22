// Lists what Plasma's task manager (the dock) has for each window and draws each task's icon into
// the file named last on the command line.
import QtQuick
import QtQuick.Window
import org.kde.taskmanager as TaskManager
import org.kde.kirigami as Kirigami

Window {
  width: 1000; height: 140; visible: true; color: "#202020"
  TaskManager.TasksModel {
    id: tasks
    filterByVirtualDesktop: false; filterByScreen: false; filterByActivity: false
    groupMode: TaskManager.TasksModel.GroupDisabled
  }
  Kirigami.Icon { id: themed; source: "app.streamhub.StreamHub"; width: 32; height: 32; x: 900 }
  Row {
    id: row
    spacing: 10
    Repeater {
      model: tasks
      delegate: Column {
        width: 120
        Kirigami.Icon { source: model.decoration; width: 64; height: 64 }
        Text { color: "white"; width: 120; elide: Text.ElideRight; text: model.display }
        Component.onCompleted: console.warn("THEME icon by name: " + (themed.valid ? "found" : "NOT found") + " | TASK " + model.display + " | appId=" + model.AppId + " | appName=" + model.AppName
          + " | launcher=" + model.LauncherUrlWithoutIcon + " | window=" + model.IsWindow + " | icon=" + model.decoration)
      }
    }
  }
  Timer {
    interval: 5000; running: true
    onTriggered: row.grabToImage(function (r) { r.saveToFile(Qt.application.arguments[Qt.application.arguments.length - 1]); console.warn("SAVED"); Qt.quit() })
  }
}
