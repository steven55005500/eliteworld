import { useState } from "react";
import { useNavigate } from "react-router-dom";
import api from "../../api/userAxios";

export default function Register() {
  const [form, setForm] = useState({
    name: "", email: "", mobile: "", password: "", sponsorId: ""
  });
  const nav = useNavigate();

  const handleChange = (e) => setForm({ ...form, [e.target.name]: e.target.value });

  const handleSubmit = async (e) => {
    e.preventDefault();
    try {
      const { data } = await api.post("/auth/register", form);
      if (data.success) {
        alert(`Registered! Your User ID: ${data.user.userId}`);
        nav("/login");
      }
    } catch (e) {
      alert(e.response?.data?.msg || "Registration failed");
    }
  };

  return (
    <div className="flex items-center justify-center h-screen bg-slate-100">
      <form onSubmit={handleSubmit} className="bg-white p-8 rounded shadow w-96">
        <h1 className="text-2xl mb-4 font-semibold text-center">Register</h1>
        {["name","email","mobile","sponsorId"].map((f)=>(
          <input key={f} name={f} placeholder={f.toUpperCase()}
            value={form[f]} onChange={handleChange}
            className="w-full mb-3 p-2 border rounded"/>
        ))}
        <input name="password" type="password" placeholder="PASSWORD"
          value={form.password} onChange={handleChange}
          className="w-full mb-4 p-2 border rounded"/>
        <button className="bg-green-600 text-white w-full py-2 rounded hover:bg-green-700">
          Register
        </button>
      </form>
    </div>
  );
}
