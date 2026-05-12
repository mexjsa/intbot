import { supabase } from './supabase-config.js';

const CHAT_LOG_COLLECTION = "intbot_responses";
const sessionId = Math.random().toString(36).substring(7);

// Función para registrar la presencia en tiempo real
function startPresence() {
    const channel = supabase.channel('online-users');
    channel.subscribe(async (status) => {
        if (status === 'SUBSCRIBED') {
            await channel.track({
                user: 'intbot-user-' + sessionId,
                online_at: new Date().toISOString(),
            });
        }
    });
}
startPresence();

// Función de resolución de Código Postal (CP) vía Supabase con Fallback local
async function resolveCP(cp) {
    if (!/^\d{5}$/.test(cp)) return null;
    
    try {
        // 1. Intentar consulta en Supabase (Base de datos remota)
        const { data, error } = await supabase
            .from('postal_codes')
            .select('*')
            .eq('cp', cp)
            .single();
            
        if (data) {
            return {
                cp: data.cp,
                estado: data.estado,
                municipio: data.municipio,
                colonias: Array.isArray(data.colonias) ? data.colonias : JSON.parse(data.colonias || '[]'),
                coords: (data.lat && data.lon) ? { lat: data.lat, lon: data.lon } : null
            };
        }
    } catch (e) {
        console.warn("Falla en Supabase CP, recurriendo a fallback local...", e);
    }
    
    // 2. Fallback: Buscar en los fragmentos JSON locales
    try {
        const prefix = cp.substring(0, 3);
        const response = await fetch(`./api/cp/${prefix}.json`);
        if (!response.ok) return null;
        const localData = await response.json();
        return localData[cp] || null;
    } catch (e) {
        console.error("Error en resolución local de CP:", e);
        return null;
    }
}

// Elementos del DOM
const chatMessages = document.getElementById('chat-messages');
const optionsContainer = document.getElementById('options-container');
const progressBar = document.getElementById('progress-bar');

// Variables de Estado del Usuario
let userData = {
    name: '',
    ageRange: '',
    gender: '',
    tipo_ubicacion: '', // 'cp', 'estado' o 'saltado'
    codigo_postal: '',
    estado: '',
    municipio: '',
    colonia: '',
    coords: null, // {lat, lon}
    emergencyContact: '',
    oms5Answers: [], // Almacena los valores de las 5 respuestas de OMS-5
    oms5Score: 0, // Suma total del Índice de Bienestar (0 a 25)
    dicotAnswers: [], // Almacena las respuestas booleanas (true para Sí, false para No) de las 6 dicotómicas
    suicideFlag: false
};

let currentPhase = 'WELCOME';
let currentQuestionIndex = 0;
let cpErrorCount = 0;

// Definición de Cuestionarios
const OMS5_QUESTIONS = [
    "1. ¿Qué tan seguido te has sentido alegre y de buen humor?",
    "2. ¿Qué tan seguido te has sentido tranquilo/a y relajado/a?",
    "3. ¿Qué tan seguido te has sentido activo/a y con energía?",
    "4. ¿Qué tan seguido te has despertado sintiéndote bien descansado/a?",
    "5. ¿Qué tan seguido has sentido que tu vida cotidiana está llena de cosas que te interesan?"
];

const DICOT_QUESTIONS = [
    "1. ¿Conozco las guías del ABC de Las Emociones?",
    "2. ¿Conozco qué es y para qué sirve La Línea de La Vida?",
    "3. ¿He contactado alguna vez a la Línea de La Vida?",
    "4. ¿He recibido en mi grupo la visita de las brigadas de pláticas interactivas de salud mental?",
    "5. ¿He tenido actividades en mi escuela sobre educación socioemocional?",
    "6. ¿He acudido en el pasado a algún servicio público de atención en salud mental?"
];

// Opciones de respuesta para el Índice de Bienestar OMS-5
const OMS5_OPTIONS = [
    { text: "Todo el tiempo", value: 5 },
    { text: "La mayor parte del tiempo", value: 4 },
    { text: "Más de la mitad del tiempo", value: 3 },
    { text: "Menos de la mitad del tiempo", value: 2 },
    { text: "De vez en cuando", value: 1 },
    { text: "Nunca", value: 0 }
];

// Opciones para las preguntas dicotómicas
const DICOT_OPTIONS = [
    { text: "Sí", value: true },
    { text: "No", value: false }
];

// Configuración de la Máquina de Estados del Chat (FLOW)
const FLOW = {
    WELCOME: {
        messages: [
            "¡Hola! 👋 Soy el asistente de CONASAMA para el Seguimiento de la estrategia el ABC de las Emociones.",
            "Este es un espacio de escucha seguro, confidencial y voluntario.",
            "Para comenzar, por favor lee y acepta nuestro Aviso de Privacidad. ¿Estás de acuerdo?"
        ],
        options: [
            { text: "Sí, estoy de acuerdo", nextPhase: 'IDENTITY' },
            { text: "No, gracias", action: () => terminateChat("Entendido. Agradecemos tu tiempo. Si en algún momento deseas participar, aquí estaremos. ¡Cuídate!") }
        ]
    },
    IDENTITY: {
        messages: ["¡Excelente! Para sentirnos más en confianza, ¿cómo te gustaría que te llame? (Puede ser tu nombre o un apodo)"],
        input: true,
        onInput: (val) => {
            userData.name = val;
            startPhase('AGE');
        }
    },
    AGE: {
        messages: ["Mucho gusto, {name}. ¿Qué rango de edad tienes?"],
        options: [
            { text: "12 a 14 años", value: "12-14" },
            { text: "15 a 17 años", value: "15-17" },
            { text: "18 a 21 años", value: "18-21" },
            { text: "22 a 25 años", value: "22-25" },
            { text: "26 a 29 años", value: "26-29" }
        ],
        nextPhase: 'GENDER'
    },
    GENDER: {
        messages: ["¿Con qué género te identificas más?"],
        options: [
            { text: "Mujer", value: "mujer" },
            { text: "Hombre", value: "hombre" },
            { text: "No binario", value: "no-binario" },
            { text: "Otro", value: "otro" },
            { text: "Prefiero no decirlo", value: "n-a" }
        ],
        nextPhase: 'LOCATION_DECISION'
    },
    LOCATION_DECISION: {
        messages: ["¿Conoces tu código postal de residencia? Si no lo recuerdas 😊, también podemos seleccionar tu estado."],
        options: [
            { text: "Sí, lo conozco", nextPhase: 'INPUT_CP' },
            { text: "No, prefiero elegir el estado", nextPhase: 'INPUT_STATE' },
            { text: "Saltar ubicación", action: () => {
                userData.tipo_ubicacion = 'saltado';
                startPhase('EMERGENCY_CONTACT');
            }}
        ]
    },
    INPUT_CP: {
        messages: ["Escribe tu código postal de 5 dígitos:"],
        input: true,
        onInput: async (val) => {
            const data = await resolveCP(val);
            if (data) {
                cpErrorCount = 0;
                userData.codigo_postal = val;
                userData.estado = data.estado;
                userData.municipio = data.municipio;
                userData.tempColonias = data.colonias;
                userData.coords = data.coords || null;
                startPhase('CONFIRM_CP');
            } else {
                cpErrorCount++;
                if (cpErrorCount >= 3) {
                    cpErrorCount = 0;
                    addMessage("Vemos que ha habido problemas para encontrar tu código postal 😥. ¿Prefieres seleccionar tu estado de la República para continuar?", 'bot');
                    renderOptions([
                        { text: "Sí, elegir mi estado", nextPhase: 'INPUT_STATE' },
                        { text: "Intentar código postal de nuevo", nextPhase: 'INPUT_CP' }
                    ], handleOptionSelect);
                } else {
                    addMessage("Ese código postal no parece válido o no fue encontrado. Por favor, revísalo e intenta de nuevo 😊", 'bot');
                    showInputFallback(FLOW.INPUT_CP.onInput);
                }
            }
        }
    },
    CONFIRM_CP: {
        messages: ["Identifiqué esta ubicación: \n📍 {estado}, {municipio}. \n\n¿Es correcta?"],
        options: [
            { text: "Sí, es correcto", action: () => {
                if (userData.tempColonias && userData.tempColonias.length > 1) {
                    startPhase('SELECT_COLONY');
                } else {
                    userData.colonia = userData.tempColonias ? userData.tempColonias[0] : 'No especificada';
                    userData.tipo_ubicacion = 'cp';
                    startPhase('EMERGENCY_CONTACT');
                }
            }},
            { text: "No, corregir", nextPhase: 'INPUT_CP' }
        ]
    },
    SELECT_COLONY: {
        messages: ["¿En qué colonia vives?"],
        onEnter: () => {
            const opts = userData.tempColonias.map(c => ({
                text: c,
                action: () => {
                    userData.colonia = c;
                    userData.tipo_ubicacion = 'cp';
                    addMessage(c, 'user');
                    startPhase('EMERGENCY_CONTACT');
                }
            }));
            opts.push({
                text: "No deseo especificar",
                action: () => {
                    userData.colonia = 'No especificada';
                    userData.tipo_ubicacion = 'cp';
                    addMessage("No deseo especificar", 'user');
                    startPhase('EMERGENCY_CONTACT');
                }
            });
            renderOptions(opts, (opt) => opt.action());
        }
    },
    INPUT_STATE: {
        messages: ["No te preocupes. ¿En qué estado de la República vives?"],
        options: [
            "Aguascalientes","Baja California","Baja California Sur","Campeche","Chiapas","Chihuahua",
            "Ciudad de México","Coahuila","Colima","Durango","Estado de México","Guanajuato",
            "Guerrero","Hidalgo","Jalisco","Michoacán","Morelos","Nayarit","Nuevo León",
            "Oaxaca","Puebla","Querétaro","Quintana Roo","San Luis Potosí","Sinaloa",
            "Sonora","Tabasco","Tamaulipas","Tlaxcala","Veracruz","Yucatán","Zacatecas"
        ].map(s => ({ text: s, value: s })),
        onSelect: (opt) => {
            userData.estado = opt.value;
            userData.tipo_ubicacion = 'estado';
            startPhase('INPUT_MUNICIPIO');
        }
    },
    INPUT_MUNICIPIO: {
        messages: ["¿Cuál es tu municipio o alcaldía?"],
        input: true,
        onInput: (val) => {
            userData.municipio = val;
            startPhase('EMERGENCY_CONTACT');
        }
    },
    EMERGENCY_CONTACT: {
        messages: [
            "¿Podrías compartirme un teléfono o correo electrónico de contacto? Se utilizará exclusivamente para hacerte llegar información relevante sobre bienestar emocional y herramientas de apoyo (es totalmente voluntario y confidencial)."
        ],
        options: [
            { text: "Escribir datos de contacto", action: () => showInputFallback(val => { userData.emergencyContact = val; startPhase('OMS5'); }) },
            { text: "Saltar este paso por ahora", nextPhase: 'OMS5' }
        ]
    },
    OMS5: {
        messages: [
            "Para conocerte mejor, queremos hacerte 5 preguntas sobre cómo te has sentido durante las últimas dos semanas.",
            "Por favor, selecciona la respuesta que mejor describa cómo te has sentido."
        ],
        questions: OMS5_QUESTIONS,
        options: OMS5_OPTIONS,
        nextPhase: 'DICOT'
    },
    DICOT: {
        messages: [
            "¡Muchas gracias por compartirme esto!",
            "Para finalizar la Encuesta del ABC de las emociones, por favor responde Sí o No a las siguientes preguntas:"
        ],
        questions: DICOT_QUESTIONS,
        options: DICOT_OPTIONS,
        nextPhase: 'RESULTS_CALC'
    },
    RESULTS_CALC: {
        action: calculateFinalResults
    }
};

// --- Lógica de la Interfaz de Usuario (UI) ---

function addMessage(text, sender = 'bot') {
    const msgDiv = document.createElement('div');
    msgDiv.className = `message ${sender}`;
    msgDiv.innerText = text;
    chatMessages.appendChild(msgDiv);
    chatMessages.scrollTop = chatMessages.scrollHeight;
}

function showTypingIndicator() {
    const indicator = document.createElement('div');
    indicator.id = 'typing-indicator';
    indicator.className = 'message bot typing';
    indicator.innerHTML = '<div class="dot"></div><div class="dot"></div><div class="dot"></div>';
    chatMessages.appendChild(indicator);
    chatMessages.scrollTop = chatMessages.scrollHeight;
}

function removeTypingIndicator() {
    const indicator = document.getElementById('typing-indicator');
    if (indicator) indicator.remove();
}

async function botSpeak(messages) {
    optionsContainer.innerHTML = '';
    for (const msg of messages) {
        showTypingIndicator();
        // Delay proporcional al tamaño del mensaje para simular interacción natural
        const delay = msg.length < 20 ? 1000 : msg.length < 50 ? 1500 : 2200;
        await new Promise(resolve => setTimeout(resolve, delay));
        removeTypingIndicator();
        addMessage(msg, 'bot');
    }
}

function renderOptions(options, onSelect) {
    optionsContainer.innerHTML = '';
    
    // Si son dos opciones (como Sí/No), usaremos un contenedor grid de dos columnas para alta estética móvil
    if (options.length === 2) {
        const gridDiv = document.createElement('div');
        gridDiv.className = 'grid-options';
        options.forEach(opt => {
            const btn = document.createElement('button');
            btn.className = 'btn-option';
            btn.innerText = opt.text;
            btn.onclick = () => {
                optionsContainer.innerHTML = '';
                addMessage(opt.text, 'user');
                onSelect(opt);
            };
            gridDiv.appendChild(btn);
        });
        optionsContainer.appendChild(gridDiv);
    } else if (options.length > 4) {
        // Para listas largas (estados, colonias, rangos): usaremos grid de 2 columnas con scrollable container
        const gridDiv = document.createElement('div');
        gridDiv.className = 'grid-scroll-options';
        options.forEach(opt => {
            const btn = document.createElement('button');
            btn.className = 'btn-option';
            btn.innerText = opt.text;
            btn.onclick = () => {
                optionsContainer.innerHTML = '';
                addMessage(opt.text, 'user');
                onSelect(opt);
            };
            gridDiv.appendChild(btn);
        });
        optionsContainer.appendChild(gridDiv);
    } else {
        options.forEach(opt => {
            const btn = document.createElement('button');
            btn.className = 'btn-option';
            btn.innerText = opt.text;
            btn.onclick = () => {
                optionsContainer.innerHTML = '';
                addMessage(opt.text, 'user');
                onSelect(opt);
            };
            optionsContainer.appendChild(btn);
        });
    }
}

function updateProgress(percent) {
    progressBar.style.width = `${percent}%`;
}

// --- Lógica del Flujo Conversacional ---

async function startPhase(phaseName) {
    console.log("Transicionando a la fase:", phaseName);
    currentPhase = phaseName;
    const phase = FLOW[phaseName];

    if (!phase) {
        console.error("Fase no encontrada en la máquina de estados:", phaseName);
        return;
    }

    if (phase.action) {
        phase.action();
        return;
    }

    if (phase.messages) {
        const msgs = getPhaseMessages(phaseName);
        await botSpeak(msgs);
    }

    if (phase.onEnter) {
        phase.onEnter();
    }

    if (phase.questions) {
        currentQuestionIndex = 0;
        askNextQuestion();
    } else if (phase.options) {
        renderOptions(phase.options, handleOptionSelect);
    } else if (phase.input) {
        showInputFallback(phase.onInput || nextFromInput);
    }
}

function getPhaseMessages(phaseName) {
    const phase = FLOW[phaseName];
    if (!phase.messages) return [];
    
    let msgs = [...phase.messages];

    return msgs.map(m => m.replace('{name}', userData.name || 'amigo/a')
                        .replace('{estado}', userData.estado || '')
                        .replace('{municipio}', userData.municipio || '')
                        .replace('{colonias}', userData.tempColonias ? userData.tempColonias.join(', ') : ''));
}

async function askNextQuestion() {
    const phase = FLOW[currentPhase];
    const totalQuestions = phase.questions.length;
    
    // Cálculo de porcentaje de progreso visual
    let progress = 0;
    if (currentPhase === 'OMS5') {
        progress = 30 + (currentQuestionIndex / totalQuestions) * 35; // De 30% a 65%
    } else if (currentPhase === 'DICOT') {
        progress = 65 + (currentQuestionIndex / totalQuestions) * 30; // De 65% a 95%
    } else {
        progress = 10;
    }
    updateProgress(progress);

    if (currentQuestionIndex < totalQuestions) {
        await botSpeak([phase.questions[currentQuestionIndex]]);
        renderOptions(phase.options, handleQuestionResponse);
    } else {
        startPhase(phase.nextPhase);
    }
}

function handleOptionSelect(opt) {
    if (opt.action) {
        opt.action();
        return;
    }
    const phase = FLOW[currentPhase];
    if (phase.onSelect) {
        phase.onSelect(opt);
        return;
    }
    if (currentPhase === 'AGE') {
        userData.ageRange = opt.value;
    }
    if (currentPhase === 'GENDER') {
        userData.gender = opt.value;
    }
    startPhase(FLOW[currentPhase].nextPhase || opt.nextPhase);
}

async function handleQuestionResponse(opt) {
    const val = opt.value;
    const phase = FLOW[currentPhase];

    // Recopilación y suma de reactivos clínicos
    if (currentPhase === 'OMS5') {
        userData.oms5Answers.push(val);
        userData.oms5Score += val;
    } else if (currentPhase === 'DICOT') {
        userData.dicotAnswers.push(val);
    }

    currentQuestionIndex++;

    if (opt.nextPhase) {
        startPhase(opt.nextPhase);
        return;
    }

    // Si hay bandera de crisis detenemos para derivación de emergencia
    if (userData.suicideFlag) {
        calculateFinalResults();
        return;
    }

    if (currentQuestionIndex < phase.questions.length) {
        askNextQuestion();
    } else {
        startPhase(phase.nextPhase);
    }
}

function showInputFallback(onSend) {
    const fallback = document.getElementById('input-fallback');
    const input = document.getElementById('user-input');
    const btn = document.getElementById('send-btn');

    fallback.style.display = 'flex';
    optionsContainer.innerHTML = '';
    input.focus();

    btn.onclick = () => {
        const val = input.value.trim();
        if (val) {
            addMessage(val, 'user');
            fallback.style.display = 'none';
            input.value = '';
            onSend(val);
        }
    };

    input.onkeyup = (e) => {
        if (e.key === 'Enter') {
            btn.click();
        }
    };
}

const CRISIS_KEYWORDS = [
    "quiero desaparecer", "no quiero vivir", "me quiero morir",
    "todo estaría mejor sin mí", "ya no puedo más", "matarme", "suicidarme"
];

function checkCrisis(text) {
    const lower = text.toLowerCase();
    if (CRISIS_KEYWORDS.some(kw => lower.includes(kw))) {
        userData.suicideFlag = true;
        calculateFinalResults(); // Salta inmediatamente a la derivación médica de urgencia
        return true;
    }
    return false;
}

function nextFromInput(val) {
    if (checkCrisis(val)) return;
    if (currentPhase === 'IDENTITY') {
        userData.name = val;
    }
    startPhase(FLOW[currentPhase].nextPhase);
}

function terminateChat(farewell) {
    botSpeak([farewell]);
    optionsContainer.innerHTML = '<span class="status" style="justify-content: center; width: 100%;">Conversación terminada.</span>';
}

// --- Evaluación Final e Inserción de Datos ---

async function calculateFinalResults() {
    optionsContainer.innerHTML = '';
    showTypingIndicator();
    updateProgress(100);

    // Guardado de Datos en Supabase Pro (rexbot -> public.intbot_responses)
    try {
        const payload = {
            name: userData.name || 'Anónimo',
            age_range: userData.ageRange || 'No especificado',
            gender: userData.gender || 'No especificado',
            tipo_ubicacion: userData.tipo_ubicacion || 'saltado',
            codigo_postal: userData.codigo_postal || null,
            estado: userData.estado || null,
            municipio: userData.municipio || null,
            colonia: userData.colonia || null,
            coords: userData.coords || null,
            emergency_contact: userData.emergencyContact || null,
            oms5_raw: userData.suicideFlag ? 0 : userData.oms5Score,
            oms5_pct: userData.suicideFlag ? 0 : (userData.oms5Score * 4),
            dicot_1_abc: userData.dicotAnswers[0] !== undefined ? userData.dicotAnswers[0] : null,
            dicot_2_lineavida: userData.dicotAnswers[1] !== undefined ? userData.dicotAnswers[1] : null,
            dicot_3_contactado: userData.dicotAnswers[2] !== undefined ? userData.dicotAnswers[2] : null,
            dicot_4_brigada: userData.dicotAnswers[3] !== undefined ? userData.dicotAnswers[3] : null,
            dicot_5_socioemocional: userData.dicotAnswers[4] !== undefined ? userData.dicotAnswers[4] : null,
            dicot_6_servicio_publico: userData.dicotAnswers[5] !== undefined ? userData.dicotAnswers[5] : null,
            suicide_flag: userData.suicideFlag,
            responses_json: {
                oms5_detailed: userData.oms5Answers,
                dicot_detailed: userData.dicotAnswers,
                submitted_at: new Date().toISOString()
            }
        };

        const { error } = await supabase
            .from(CHAT_LOG_COLLECTION)
            .insert([payload]);

        if (error) throw error;
        console.log("Respuestas guardadas con éxito en Supabase Pro.");
    } catch (e) {
        console.error("Error al registrar respuestas en Supabase:", e);
    }

    await new Promise(r => setTimeout(r, 1200));
    removeTypingIndicator();

    // 🚨 RUTA CRÍTICA: Bandera de Suicidio / Crisis Inmediata
    if (userData.suicideFlag) {
        await botSpeak([
            "Lo que me estás contando es sumamente valioso e importante, y quiero asegurarme de que estés a salvo.",
            "En este momento voy a transferirte a la atención de un psicólogo humano especializado de la Línea de la Vida para que te asista personalmente. Por favor, no cierres este chat."
        ]);
        
        optionsContainer.innerHTML = `
            <div class="handoff-alert">🚨 Enlazando con atención clínica humana de urgencia...</div>
            <button class="btn-option" style="background: var(--accent); color: white; border: none; margin-top: 12px; font-weight: 700; text-align: center; justify-content: center;" onclick="window.open('tel:8009112000')">
                📞 Llamar Directo a Línea de la Vida
            </button>
        `;
        
        document.getElementById('emergency-modal').style.display = 'flex';
        return;
    }

    // ⚠️ EVALUACIÓN DE BIENESTAR OMS-5 (Según reglas de CONASAMA)
    // El criterio para bajo bienestar (Cribado Positivo) es:
    // 1. Sumen 13 o menos (userData.oms5Score <= 13)
    // 2. O que sumen más de 13 pero tengan un 0 (Nunca) en cualquiera de las afirmaciones (userData.oms5Answers.includes(0))
    const sumLessThanOrEqual13 = userData.oms5Score <= 13;
    const hasZeroAnswer = userData.oms5Answers.includes(0);
    const hasLowWellBeing = sumLessThanOrEqual13 || hasZeroAnswer;
    
    if (hasLowWellBeing) {
        await botSpeak([
            `¡Muchísimas gracias por tu total sinceridad, ${userData.name}!`,
            "A través de tus respuestas, detectamos algunas señales de que tu bienestar emocional podría estar requiriendo mayor atención en este momento.",
            "Queremos acompañarte. Te sugerimos ponerte en contacto de forma gratuita y confidencial con los especialistas de la Línea de la Vida para recibir orientación personalizada, quienes pueden escucharte a toda hora.",
            "¿Te gustaría que te comuniquemos con ellos en este momento?"
        ]);
        
        renderOptions([
            { text: "Sí, deseo hablar con alguien ahora", action: () => window.open('tel:8009112000') },
            { text: "Prefiero en otro momento, gracias", action: () => addMessage("Entendido. Recuerda que no estás solo/a. Por favor guarda el número 800 911 2000. Estaremos aquí siempre para ti. ¡Un fuerte abrazo!", 'bot') }
        ], (opt) => opt.action());
        return;
    }

    // ✅ CASO ÓPTIMO: Buen nivel de Bienestar
    await botSpeak([
        "¡Excelente, hemos terminado de recopilar tu información para la Encuesta del ABC de las emociones!",
        "Tus respuestas indican que actualmente cuentas con un buen nivel de bienestar emocional. ¡Eso es maravilloso! Sigue cuidando de ti y realizando actividades que te apasionen.",
        "Te comparto la Guía Oficial de Autocuidado para la Salud Mental de la Secretaría de Salud para que la tengas de consulta.",
        "¡Muchas gracias por participar con nosotros hoy!"
    ]);

    renderOptions([
        { text: "📖 Abrir Guía de Autocuidado", action: () => window.open('https://www.gob.mx/salud/documentos/guia-de-autocuidado-para-la-salud-mental') },
        { text: "Finalizar conversación", action: () => terminateChat("¡Cuídate mucho y que tengas un día excelente!") }
    ], (opt) => opt.action());
}

// Inicialización del Chat al cargar la página
document.addEventListener('DOMContentLoaded', () => {
    startPhase('WELCOME');
    
    // Configurar acción de cierre de modal de emergencia
    const closeModalBtn = document.getElementById('close-modal-btn');
    if (closeModalBtn) {
        closeModalBtn.onclick = () => {
            document.getElementById('emergency-modal').style.display = 'none';
        };
    }
});
