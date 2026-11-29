const createUserGate = ({ max, message }) => {
    const active = new Map();

    return (req, res, next) => {
        const key = req.user?.id;

        if (!key) {
            return res.status(401).json({
                status: false,
                message: "Please login first"
            });
        }

        const running = active.get(key) ?? 0;

        if (running >= max) {
            res.set("Retry-After", "10");
            return res.status(429).json({
                status: false,
                message
            });
        }

        active.set(key, running + 1);

        let released = false;

        const release = () => {
            if (released) {
                return;
            }

            released = true;

            const left = (active.get(key) ?? 1) - 1;

            if (left <= 0) {
                active.delete(key);
            } else {
                active.set(key, left);
            }
        };

        res.on("finish", release);
        res.on("close", release);

        next();
    };
};

export const downloadConcurrency = createUserGate({
    max: 2,
    message: "You already have downloads running. Wait for one to finish."
});

export const uploadConcurrency = createUserGate({
    max: 2,
    message: "You already have uploads running. Wait for one to finish."
});
