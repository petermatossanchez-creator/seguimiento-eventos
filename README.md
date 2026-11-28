# Seguimiento de Eventos — Picaderas y Buffets

App web instalable en el iPhone para dar seguimiento a pedidos de picaderas y
servicios de buffet: estados, checklist de trabajo, gastos reales y margen
obtenido frente a lo cotizado.

**Estos archivos son solo la interfaz.** Los datos viven en una hoja de Google
Sheets privada, a la que la app se conecta mediante Google Apps Script.

Este repositorio **no contiene credenciales**: la dirección del servidor y el
token se escriben una sola vez en cada teléfono, desde la pantalla de Ajustes de
la app, y se guardan únicamente en ese dispositivo.

## Cómo instalarla en el iPhone

1. Abrir la dirección de GitHub Pages de este repositorio en **Safari**.
2. Tocar **Compartir** → **Añadir a pantalla de inicio**.
3. Abrir la app desde el icono y, en **Ajustes**, escribir la URL del servidor
   y el token.

## Archivos

| Archivo | Para qué |
|---|---|
| `index.html` | Las pantallas de la app. |
| `app.js` | La lógica: conexión con el servidor, cálculos y cola sin conexión. |
| `estilos.css` | El diseño. |
| `manifest.json` | Lo que permite instalarla como app. |
| `sw.js` | Guarda la app en el teléfono para que abra sin señal. |
| `iconos/` | Iconos de la pantalla de inicio. |
Publicado
