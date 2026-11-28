import ReactDOM from "react-dom/client";
import App from "./App";
import "./styles.css";

const root = document.getElementById("root");
if (!root) {
  throw new Error("STARWAYS could not find its root element.");
}

ReactDOM.createRoot(root).render(<App />);
