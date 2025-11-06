import mongoose from "mongoose";


const AdminSchema = new mongoose.Schema(
{
name: String,
email: { type: String, unique: true, required: true },
password: { type: String, required: true },
role: { type: String, default: "admin" }
},
{ timestamps: true }
);


export default mongoose.model("Admin", AdminSchema);