package lar.app.ui.kit

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import lar.app.ui.theme.LarTheme

/** Fundo pastel, inicial escura e anel fino na cor da pessoa; a foto, quando há, cobre o pastel. */
@Composable
fun PersonAvatar(
    letter: String,
    color: String?,
    photo: ImageBitmap?,
    modifier: Modifier = Modifier,
    size: Dp = 40.dp,
    /** Escolhido num formulário: o anel fica mais grosso (a marca de escolhido vai ao lado, com o nome). */
    chosen: Boolean = false,
) {
    val person = LarTheme.colors.person(color)
    Box(
        modifier
            // A inicial é só enfeite: o nome da pessoa está sempre ao lado.
            .clearAndSetSemantics {}
            .size(size)
            .border(if (chosen) size / 14 else size / 32, person.ring, CircleShape)
            .padding(if (chosen) size / 10 else size / 16)
            .background(person.background, CircleShape),
        contentAlignment = Alignment.Center,
    ) {
        if (photo == null) {
            Text(
                letter,
                color = person.initial,
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.ExtraBold,
                fontSize = (size.value * 3 / 8).sp,
                lineHeight = (size.value / 2).sp,
            )
        } else {
            Image(photo, null, Modifier.fillMaxSize().clip(CircleShape), contentScale = ContentScale.Crop)
        }
    }
}
