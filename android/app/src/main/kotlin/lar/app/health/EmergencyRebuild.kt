package lar.app.health

import android.content.Context
import lar.app.data.LarDatabase
import lar.app.data.MetaKeys
import lar.app.data.toLocal
import lar.app.files.Photos
import java.time.LocalDate

/**
 * Refaz a cópia da ficha sem login a partir do banco, inteira: o que saiu (opção desligada, pessoa
 * que o celular deixou de ver, criança que fez 18 anos) some junto. Depois de cada sync e de cada
 * gravação da ficha feita aqui.
 */
fun rebuildEmergencyCopy(
    context: Context,
    database: LarDatabase,
    today: LocalDate = today(),
) = synchronized(EmergencyCopy.LOCK) { rebuildLocked(context, database, today) }

private fun rebuildLocked(
    context: Context,
    database: LarDatabase,
    today: LocalDate,
) {
    val copy = EmergencyFiles.of(context)
    val dao = database.sync()
    // A criança com login nunca tem a cópia.
    if (dao.meta(MetaKeys.ROLE) == "child") {
        copy.write(emptyList())
        return
    }
    val gone = dao.deleting().toSet()
    val photos = Photos.store(context)
    val entries =
        emergencyCopyEntries(
            people = dao.people().map { it.toLocal() }.filterNot { it.id in gone },
            users = dao.users().map { it.toLocal() },
            cards =
                database
                    .health()
                    .cards()
                    .map { it.toLocal() }
                    .filterNot { it.id in gone },
            documents = dao.documents().map { it.toLocal() }.filterNot { it.id in gone },
            today = today,
            photo = photos::read,
        )
    copy.write(entries)
}
