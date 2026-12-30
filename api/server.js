require('dotenv').config();
const express = require('express');
const bodyParser = require('body-parser');
const cors = require('cors');
const { connectDB, pool } = require('./db');
const userRouter = require('./router');
const {
    IMAGE_ROOT,
    getLatestCameraPayload,
    getLatestStationImage,
    getStationCount,
} = require('./cameraWatcher');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(bodyParser.json({ limit: '50mb' }));
app.use(bodyParser.urlencoded({ limit: '50mb', extended: true }));
app.use(cors());
app.use(express.json({ limit: '50mb' }));

// Increase URL-encoded payload limit
app.use(express.urlencoded({ limit: '52428800', extended: true }));
// app.use(express.limit(100000000));
connectDB();

app.get('/health', async (req, res) => {
    try {
        await pool.query('SELECT 1');
        res.status(200).json({ status: 'ok' });
    } catch (err) {
        res.status(500).json({ status: 'error', error: err.message });
    }
});

app.use('/images', express.static(IMAGE_ROOT));

app.get('/api/camera/health', (req, res) => {
    res.json({
        status: 'running',
        imageRoot: IMAGE_ROOT,
        stations: getStationCount(),
    });
});

app.get('/api/camera/latest', (req, res) => {
    res.json(getLatestCameraPayload());
});

app.get('/api/camera/latest/:station', (req, res) => {
    const image = getLatestStationImage(req.params.station);
    if (!image) {
        return res.status(404).json({
            success: false,
            message: 'No image found for this station',
        });
    }
    res.json({
        success: true,
        data: {
            station: image.station,
            image: image.image,
            fileName: image.fileName,
            updatedAt: image.updatedAt,
        },
    });
});

app.use('/api', userRouter);

// app.get('/api/data', async (req, res) => {
//     try {
//         console.log("Querying database...");
//         const result = await pool.query('SELECT * FROM ecfs_data');
//         res.json(result.rows);
//     } catch (err){
//         console.error('Error fetching data:', err);
//         res.status(500).json({error: 'Failed to fetch data' })
//     }
// });

const http = require('http');

const { initWebSocket } = require('./websocket');

const server = http.createServer(app);
initWebSocket(server);

server.listen(PORT, () => {
    console.log(`Server is running on http://localhost:${PORT}`);
});



