# Asistente Conversacional de Brigadas Escolares (intbot)

Este es el chatbot oficial de **CONASAMA** diseñado para el levantamiento de datos y detección temprana de jóvenes en riesgo durante las brigadas de intervención escolar. 

El sistema utiliza un motor de estados conversacional, optimizado para dispositivos móviles y web, y se conecta en tiempo real a la infraestructura Pro de Supabase (**rexbot**).

---

## 📋 Características Principales

1. **Flujo de Consentimiento y Demografía**: Captura de nombre, rango de edad, género, y número de contacto voluntario para emergencias.
2. **Detección Geográfica Inteligente**: Resolución automática de Código Postal (CP) consultando la tabla `postal_codes` en Supabase (con fallback local offline a archivos JSON).
3. **Índice de Bienestar OMS-5 (WHO-5)**: Mide el estado de bienestar general de las últimas dos semanas mediante 5 reactivos con puntuaciones del 0 al 5.
4. **Preguntas Dicotómicas de Brigada**: Cuestionario complementario de 6 reactivos tipo Sí/No para monitorear el impacto de las guías de autocuidado (ABC de las Emociones), conocimiento de la Línea de la Vida, asistencia de brigadas anteriores y uso de servicios públicos.
5. **Escáner Semántico de Crisis Activo**: Analiza en tiempo real las respuestas de texto libre para detectar ideaciones suicidas o crisis emocionales severas, disparando de inmediato la derivación crítica a la **Línea de la Vida (800 911 2000)**.
6. **Persistencia Directa**: Envío inmediato de resultados estructurados a la tabla `public.intbot_responses` en Supabase Pro.

---

## 🛠️ Estructura de la Base de Datos

Las respuestas recolectadas por este chatbot se almacenan de forma segura en la tabla `public.intbot_responses` de tu proyecto de Supabase Pro (`mentalsalud`).

### Esquema de la Tabla SQL
```sql
CREATE TABLE IF NOT EXISTS public.intbot_responses (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()),
    name TEXT,
    age_range TEXT,
    gender TEXT,
    tipo_ubicacion TEXT,
    codigo_postal TEXT,
    estado TEXT,
    municipio TEXT,
    colonia TEXT,
    coords JSONB,
    emergency_contact TEXT,
    oms5_raw INTEGER, -- Suma directa de las 5 preguntas (0 a 25)
    oms5_pct INTEGER, -- Porcentaje calculado (bruto * 4) (0 a 100)
    dicot_1_abc BOOLEAN, -- ¿Conozco las guías del ABC de Las Emociones?
    dicot_2_lineavida BOOLEAN, -- ¿Conozco qué es y para qué sirve La Línea de La Vida?
    dicot_3_contactado BOOLEAN, -- ¿He contactado a la Línea de La Vida?
    dicot_4_brigada BOOLEAN, -- ¿He recibido en mi grupo visita de las brigadas?
    dicot_5_socioemocional BOOLEAN, -- ¿He tenido actividades en mi escuela?
    dicot_6_servicio_publico BOOLEAN, -- ¿He acudido a algún servicio público?
    suicide_flag BOOLEAN DEFAULT false, -- Activada por palabras clave de crisis
    responses_json JSONB -- Payload de respaldo con todas las respuestas crudas
);

-- Políticas de Seguridad (RLS)
ALTER TABLE public.intbot_responses ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Permitir inserciones anónimas" ON public.intbot_responses FOR INSERT WITH CHECK (true);
CREATE POLICY "Permitir lecturas anónimas" ON public.intbot_responses FOR SELECT USING (true);
```

---

## 💻 Ejecución y Desarrollo Local

Al ser un desarrollo nativo en Vanilla JS y HTML5, no requiere complejos compiladores ni dependencias del servidor:

1. **Servidor Local Directo**: Abre la carpeta en VS Code y corre la extensión **Live Server** o ejecuta:
   ```bash
   npx serve .
   ```
2. **Abriendo en el Navegador**: Visita `http://localhost:3000` o la IP local correspondiente.

---

## 🚀 Despliegue de Producción

Este bot está diseñado para ser desplegado instantáneamente en servicios estáticos gratuitos como **GitHub Pages**, **Vercel** o **Netlify**:

1. Sube los archivos a tu repositorio de GitHub `https://github.com/mexjsa/intbot`.
2. Habilita **GitHub Pages** apuntando a la rama `main` (directorio `/` o raíz).
3. Listo. El sitio estará disponible públicamente de inmediato con conexión directa y segura a la base de datos de producción.

---
*Desarrollado en colaboración con CONASAMA, 2026.*
