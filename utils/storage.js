import fs from "fs/promises";
import path from "path";
import dotenv from "dotenv";
dotenv.config();

let root_dict = process.env.FILE_PATH;

let createDictionary = async (userId) => {
    let userDictionary = path.join(
        root_dict,
        userId.toString()
    );

    await fs.mkdir(userDictionary, {
        recursive: true
    })

    return userDictionary;
}

export default createDictionary;
