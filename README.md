# 📚 Práctica Administrativa

Aplicación web en español (Chile) diseñada para que estudiantes del curso **Asistente Administrativo Contable** practiquen **Contabilidad, Excel y Word** con retroalimentación paso a paso de un tutor con IA (Gemini).

Cada módulo organiza las actividades en un mapa progresivo de niveles: solo el primer nivel comienza desbloqueado y el siguiente se habilita únicamente al alcanzar el **100%** en la actividad actual.

---

## 🧩 Módulos incluidos

### 🧮 Contabilidad (`C1` – `C4`)
- **C1 — Clasificación de cuentas:** clasificación entre Activo, Pasivo, Pérdida y Ganancia.
- **C2 — Naturaleza de saldos:** identificación de saldo Deudor o Acreedor según el tipo de cuenta.
- **C3 — Libro Diario con IVA 19%:** registro editable con fecha, autocompletar del plan de cuentas, glosa, Debe, Haber y cuadratura en vivo.
- **C4 — Remuneraciones y descuentos AFP:** cálculo de tasas y descuentos previsionales por trabajador y totales por AFP.

### 📊 Excel (`E1` – `E10`)
- Recorrido progresivo desde **Autosuma (`SUMA`)** y **cálculo de IVA 19%** hasta funciones condicionales (`SI`, `SUMAR.SI`, `CONTAR.SI`), **`BUSCARV`** y **Tablas Dinámicas**.
- Dos modalidades de trabajo:
  - **Hoja interactiva integrada** directamente en el navegador (soporta fórmulas en español e inglés).
  - **Plantilla `.xlsx` descargable** (generada con SheetJS) para trabajar en Microsoft Excel real y subir el archivo terminado para su revisión.

### 📝 Word (`W0` – `W8` + `W9` opcional)
Basado en el material de **Fundación TACAL**:
- **W0 (Quiz conceptual):** cuestionario de 12 preguntas con alternativas mezcladas, pistas pedagógicas y repetición enfocada solo en las preguntas falladas.
- **W1 – W8 (Prácticas `.docx`):** configuración de página Carta/Normal, formato de fuente y párrafo, modificación real de estilos (`Normal`, `Título 1`, `Título 2`), saneamiento de formato, buscar/reemplazar, tablas y memorándum oficial.
  - Plantillas `.docx` descargables en los niveles correspondientes (`W1`, `W3`, `W6`, `W7`).
  - Inspección directa del XML interno del archivo `.docx` (`word/document.xml`, `word/styles.xml`, `word/numbering.xml`) mediante `JSZip` y `DOMParser`, incluyendo auditoría de limpieza con `¶` (doble Enter, espacios dobles/iniciales y tabulaciones).
- **W9 (Opcional · Repaso):** quiz aleatorio de 10 atajos de teclado de Word en Windows en español tomados de un banco de 24 comandos.

---

## 🤖 Cómo funciona la revisión con el tutor IA

1. **Inicio de sesión con Google:** para usar la revisión con el tutor IA y generar ejercicios nuevos se requiere iniciar sesión con Google (autenticación verificada en el servidor con Firebase Admin). **Excepción:** los cuestionarios interactivos de Word (`W0` y `W9`) se corrigen localmente por código y funcionan sin cuenta.
2. **El servidor no confía en la actividad enviada por el navegador:** las actividades base se leen siempre desde `actividades.json` y los ejercicios generados por IA solo se aceptan si conservan la firma HMAC que el servidor les puso al crearlos.
3. **Validación objetiva por código primero:** antes de consultar a Gemini, JavaScript verifica los criterios objetivos (cuadratura Debe = Haber, clasificación exacta, resultados y fórmulas de Excel con tolerancia de redondeo, o propiedades reales del `.docx`).
4. **Retroalimentación guiada por IA:** Gemini recibe el reporte de validación como verdad base, evalúa los criterios interpretativos (como glosas o redacción formal) y redacta pistas pedagógicas en español de Chile.
5. **Nunca entrega la respuesta:** el tutor no revela el valor exacto, la cuenta correcta, la medida exacta ni la fórmula completa; hace preguntas o indica qué concepto o pestaña revisar.
6. **Pistas progresivas:** tras 3 intentos fallidos en un mismo criterio, la orientación se vuelve más concreta sin regalar la solución.
7. **Avance al 100% y práctica extra:** al aprobar con 100 puntos se muestra celebración con confeti y se desbloquea el siguiente nivel. Además, cada actividad permite descargar sus instrucciones en PDF (sin pauta de solución) y generar ejercicios nuevos de práctica con IA.

---

## 🛠️ Tecnologías utilizadas

- **Frontend:** React 19, TypeScript, Vite 8, Tailwind CSS 4, Lucide React, Motion, Canvas Confetti.
- **Backend:** Express, `firebase-admin` (verificación de tokens de Firebase Auth en `/api/review` y `/api/generate-exercise`), `express-rate-limit` (límite de 30 solicitudes cada 15 minutos por usuario), `tsx`.
- **IA:** Google Gemini API mediante `@google/genai` (ejecutada exclusivamente en el servidor).
- **Persistencia y autenticación:** Firebase Authentication (Google) y Cloud Firestore con respaldo automático en `localStorage`.
- **Procesamiento de documentos:**
  - `xlsx` (SheetJS) para lectura y generación de plantillas Excel.
  - `jszip` y `docx` para inspección OOXML y generación de plantillas Word `.docx`.
  - `jspdf` para exportar guías de actividad en PDF.

---

## 📁 Estructura del proyecto

```text
.
├── actividades.json              # Banco de actividades (C1–C4, E1–E10, W0–W9) y plan de cuentas
├── server.ts                     # Servidor Express + Vite middleware + rutas /api/review y /api/generate-exercise
├── server/
│   └── activities.ts             # Catálogo oficial de actividades, firma de ejercicios generados y saneamiento de datos
├── index.html                    # Punto de entrada HTML
├── package.json                  # Dependencias y scripts
├── tsconfig.json                 # Configuración de TypeScript
├── vite.config.ts                # Configuración de Vite y Tailwind
├── firestore.rules               # Reglas de seguridad de Cloud Firestore
├── firebase.json                 # Configuración del emulador de Firestore (pruebas de reglas)
├── vitest.config.ts              # Configuración de las pruebas
├── tests/
│   ├── unit/                     # Pruebas de validadores, motor Excel y lógica del servidor
│   └── rules/                    # Pruebas de las reglas de Firestore contra el emulador
├── firebase-blueprint.json       # Esquema de colecciones de Firestore
├── firebase-applet-config.json   # Configuración del proyecto Firebase
├── .env.example                  # Variables de entorno requeridas
└── src/
    ├── main.tsx                  # Montaje de la aplicación React
    ├── App.tsx                   # Navegación principal, sesión Firebase y progreso
    ├── types.ts                  # Tipos TypeScript compartidos
    ├── index.css                 # Estilos base con Tailwind CSS
    ├── components/
    │   ├── TopBar.tsx
    │   ├── HomeView.tsx
    │   ├── LevelMapView.tsx
    │   ├── ActivityWorkspaceView.tsx
    │   ├── ReviewResultPanel.tsx
    │   ├── ProgressView.tsx
    │   ├── ErrorBoundary.tsx
    │   └── workspaces/
    │       ├── AccountingWorkspace.tsx
    │       ├── ExcelWorkspace.tsx
    │       ├── WordWorkspace.tsx
    │       └── WordQuizWorkspace.tsx
    └── lib/
        ├── excelEngine.ts        # Motor de fórmulas Excel, números chilenos y exportación .xlsx
        ├── wordDocxEngine.ts     # Parser OOXML (.docx), validadores TACAL y generador de plantillas
        ├── validators.ts         # Validación determinista por módulo
        ├── pdfExport.ts          # Generador de guías de actividad en PDF
        ├── firebase.ts           # Inicialización de Firebase Auth y Firestore
        └── storage.ts            # Persistencia local y sincronización con Firestore
```

---

## 🚀 Instalación y ejecución

### Requisitos previos
- Node.js 22 o superior (el servidor se ejecuta con tsx).
- Java 21 o superior, solo para ejecutar las pruebas de reglas de Firestore con el emulador.
- Una clave de API de Google Gemini (`GEMINI_API_KEY`).

### Pasos

1. **Clonar el repositorio:**
   ```bash
   git clone https://github.com/Yeremy-B/Practicas_administrativas.git
   cd Practicas_administrativas
   ```

2. **Instalar dependencias:**
   ```bash
   npm install
   ```

3. **Configurar variables de entorno:**
   Crea un archivo `.env` en la raíz del proyecto tomando como base `.env.example`:
   ```env
   GEMINI_API_KEY="TU_CLAVE_DE_GEMINI"
   ACTIVITY_SIGNING_SECRET="un-secreto-largo-y-aleatorio"
   ```

   | Variable | Obligatoria | Descripción |
   |---|---|---|
   | `GEMINI_API_KEY` | Sí | Clave de la API de Gemini. |
   | `GEMINI_MODEL` | No | Modelo de Gemini a usar. Si no se define, se usa el valor por defecto de `server/activities.ts`. |
   | `ACTIVITY_SIGNING_SECRET` | Recomendada | Secreto con el que el servidor firma los ejercicios generados por IA. Si falta, se usa uno temporal y esos ejercicios dejan de ser válidos al reiniciar el servidor. |
   | `PORT` | No | Puerto del servidor (por defecto `3000`). |

4. **Ejecutar en modo desarrollo:**
   ```bash
   npm run dev
   ```
   La aplicación quedará disponible en `http://localhost:3000`.

### Otros comandos disponibles
- Ejecutar las pruebas unitarias:
  ```bash
  npm test
  ```
- Ejecutar las pruebas de reglas de Firestore (levanta el emulador automáticamente; requiere Java 21+):
  ```bash
  npm run test:rules
  ```
- Verificar tipos TypeScript:
  ```bash
  npm run lint
  ```
- Compilar para producción:
  ```bash
  npm run build
  ```
- Iniciar el servidor en producción (tras `npm run build` con `NODE_ENV=production`):
  ```bash
  npm start
  ```

---

## 📄 Licencia

Este proyecto se distribuye bajo la **Licencia MIT**.

Copyright (c) 2026 **Yeremy Briones Herrera**.

Se concede permiso, de forma gratuita, a cualquier persona que obtenga una copia de este software y de los archivos de documentación asociados, para utilizar el software sin restricción, incluyendo sin limitación los derechos de usar, copiar, modificar, fusionar, publicar, distribuir, sublicenciar y/o vender copias del software, sujeto a incluir el aviso de copyright y esta nota de permiso en todas las copias o partes sustanciales del software.
